import { buildUvManifest, packTab, type PackedTab } from './atlasPacker';
import {
  exportFullTabGlb,
  exportReferencePackZip,
  exportReleaseZipBundle,
  exportSelectedPropGlb,
} from './gameExporter';
import { TabPbrManager, type IndividualChannel, type PbrState } from './pbrManager';
import { buildTexturePrompts } from './promptBuilder';
import { QUALITY_PROFILES } from './qualityProfiles';
import {
  downloadCanvasPng,
  downloadJson,
  generateStarterMapCanvas,
  renderAtlasPreview,
  type StarterMapKind,
} from './referenceGen';
import type {
  ExportFormat,
  ExportResolution,
  KitDefinition,
  QualityProfileId,
  StudioConfig,
  TabKitDefinition,
  VideoFps,
  VideoResolution,
} from './types';
import { startShowcaseVideoRender, type VideoRenderHandle } from './videoRenderer';
import { StudioViewport, type CameraPreset, type ViewMode } from './viewport';

interface TabRuntime {
  def: TabKitDefinition;
  layout: PackedTab;
  pbr: TabPbrManager;
  starters: {
    albedo: HTMLCanvasElement;
    colorId: HTMLCanvasElement;
    normal: HTMLCanvasElement;
    depth: HTMLCanvasElement;
    orm: HTMLCanvasElement;
    emissive?: HTMLCanvasElement;
  };
  hasEmissive: boolean;
}

type PbrUploadKind = 'albedo' | 'normal' | 'depth' | 'orm' | 'ao' | 'roughness' | 'metalness' | 'emissive';

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function q<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`UI element not found: ${selector}`);
  return el;
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class StudioShell {
  private readonly root: HTMLElement;
  private readonly config: StudioConfig;
  private readonly tabs: TabKitDefinition[];
  private readonly runtimes = new Map<string, TabRuntime>();
  private readonly viewport: StudioViewport;

  private tabbarEl!: HTMLElement;
  private propListEl!: HTMLElement;
  private propCountEl!: HTMLElement;
  private hudEl!: HTMLElement;
  private modeChipEl!: HTMLElement;
  private rightContentEl!: HTMLElement;
  private modalEl!: HTMLElement;
  private previewCanvasEl!: HTMLCanvasElement;
  private previewTitleEl!: HTMLElement;
  private previewMetaEl!: HTMLElement;
  private toastEl!: HTMLElement;

  private activeTabId = '';
  private activeQuality: QualityProfileId;
  private selectedIndex = 0;
  private viewMode: ViewMode = 'showcase';
  private previewKind: StarterMapKind = 'albedo';
  private previewLabels = true;
  private exportResolution: ExportResolution;
  private exportFormat: ExportFormat;
  private videoResolution: VideoResolution;
  private videoFps: VideoFps;
  private videoHandle: VideoRenderHandle | null = null;
  private videoStatus = '';
  private videoProgress = 0;
  private exportStatus = '';
  private checkerEnabled = false;
  private wireframeEnabled = false;
  private gridEnabled = true;
  private scaleEnabled: boolean;
  private turntableEnabled = false;
  private rigsEnabled = true;
  private neutralStudio = false;
  private toastTimer = 0;

  constructor(root: HTMLElement, config: StudioConfig, kits: KitDefinition[]) {
    this.root = root;
    this.config = config;
    this.tabs = kits.flatMap((k) => k.tabs);
    if (this.tabs.length === 0) throw new Error('No asset tabs registered in src/kit/index.ts.');

    this.activeQuality = config.qualityProfile;
    this.exportResolution = config.defaultExportResolution;
    this.exportFormat = config.defaultExportFormat;
    this.videoResolution = config.video.resolution;
    this.videoFps = config.video.fps;
    this.scaleEnabled = config.scaleBar.enabled;
    this.neutralStudio = config.features.sunnyTheme === false;

    document.title = `${config.title} — ${config.subtitle}`;
    this.root.classList.add('studio-root');
    this.root.innerHTML = this.template();
    this.captureElements();
    this.viewport = new StudioViewport(q<HTMLElement>(this.root, '#viewport'), this.activeQuality, config.scaleBar);
    if (this.neutralStudio) this.viewport.setNeutralStudio(true);

    this.bindStaticEvents();
    this.bindRightPanelEvents();
    this.renderTabs();
    this.activateTab(this.tabs[0].id);
    window.setInterval(() => this.updateTelemetry(), 250);
  }

  private template(): string {
    const qualityOptions = Object.values(QUALITY_PROFILES)
      .map(
        (p) =>
          `<option value="${p.id}" ${p.id === this.activeQuality ? 'selected' : ''}>${esc(p.label)}</option>`,
      )
      .join('');

    return `
      <div class="studio-shell">
        <header class="topbar">
          <div class="brand">
            <span class="brand-mark" aria-hidden="true"></span>
            <div>
              <div class="brand-title">${esc(this.config.title)}</div>
              <div class="brand-sub">${esc(this.config.subtitle)} · ${esc(this.config.version)}</div>
            </div>
          </div>
          <nav class="tabbar" id="tabbar" role="tablist" aria-label="Asset categories"></nav>
          <div class="topbar-right">
            ${
              this.config.features.enableQualitySwitcher
                ? `<label class="inline-select"><span>Quality</span><select id="quality-select">${qualityOptions}</select></label>`
                : ''
            }
            <div class="mode-chip" id="mode-chip">Showcase</div>
          </div>
        </header>

        <main class="workspace">
          <aside class="left-rail">
            <div class="rail-header">
              <div>
                <div class="eyebrow">ASSETS</div>
                <div class="rail-title" id="prop-count">0 assets</div>
              </div>
              <div class="segmented">
                <button type="button" data-mode="showcase" class="active">Grid</button>
                <button type="button" data-mode="inspector">Solo</button>
              </div>
            </div>
            <div class="prop-list" id="prop-list"></div>
          </aside>

          <section class="viewport-stage">
            <div id="viewport" class="viewport-mount"></div>
            <div class="hud-bar" id="hud"></div>
            <div class="viewport-toolbar">
              <div class="tool-group">
                <button type="button" data-cam="hero" title="3/4 Hero view">3/4</button>
                <button type="button" data-cam="front" title="Front view">Front</button>
                <button type="button" data-cam="side" title="Side view">Side</button>
                <button type="button" data-cam="top" title="Top view">Top</button>
              </div>
              <div class="tool-group">
                <button type="button" data-toggle="checker">Checker</button>
                <button type="button" data-toggle="wireframe">Wire</button>
                <button type="button" data-toggle="flat">Flat</button>
                <button type="button" data-toggle="grid" class="active">Grid</button>
                ${this.config.scaleBar.enabled ? `<button type="button" data-toggle="scale" class="active">Scale</button>` : ''}
                <button type="button" data-toggle="turntable">Spin</button>
                <button type="button" data-toggle="rigs" class="active">Rigs</button>
                <button type="button" data-toggle="neutral" title="Switch between Sunny Toy Workshop and Neutral Grey Studio">Neutral</button>
              </div>
            </div>
          </section>

          <aside class="right-rail">
            <div class="right-content" id="right-content"></div>
          </aside>
        </main>

        <div class="modal-backdrop" id="atlas-modal" hidden>
          <div class="modal-card">
            <header class="modal-header">
              <div>
                <div class="eyebrow">2D ATLAS PREVIEW</div>
                <h2 id="preview-title">Atlas</h2>
                <div class="modal-meta" id="preview-meta"></div>
              </div>
              <button type="button" class="icon-button" data-close aria-label="Close">×</button>
            </header>
            <div class="modal-tabs" id="preview-map-tabs">
              <button type="button" data-preview="albedo" class="active">Albedo</button>
              <button type="button" data-preview="color-id">Color-ID</button>
              <button type="button" data-preview="normal">Normal (+Y)</button>
              ${this.config.features.enableDepth ? `<button type="button" data-preview="depth">Depth</button>` : ''}
              <button type="button" data-preview="orm">ORM</button>
              ${this.config.features.enableEmissive ? `<button type="button" data-preview="emissive">Emissive</button>` : ''}
              <label class="modal-check"><input type="checkbox" id="chk-preview-labels" checked /> Labels & safe zone</label>
            </div>
            <div class="modal-canvas-wrap">
              <canvas id="preview-canvas" width="900" height="900"></canvas>
            </div>
            <footer class="modal-footer">
              <button type="button" class="secondary-button" data-action="dl-current-map">Download Shown PNG</button>
              <button type="button" class="secondary-button" data-action="dl-manifest">Download UV Manifest</button>
              ${this.config.features.enableRefPack ? `<button type="button" class="primary-button" data-action="dl-ref-pack">Download Ref Pack (.zip)</button>` : ''}
            </footer>
          </div>
        </div>

        <div class="toast" id="toast" hidden></div>
      </div>
    `;
  }

  private captureElements(): void {
    this.tabbarEl = q(this.root, '#tabbar');
    this.propListEl = q(this.root, '#prop-list');
    this.propCountEl = q(this.root, '#prop-count');
    this.hudEl = q(this.root, '#hud');
    this.modeChipEl = q(this.root, '#mode-chip');
    this.rightContentEl = q(this.root, '#right-content');
    this.modalEl = q(this.root, '#atlas-modal');
    this.previewCanvasEl = q(this.root, '#preview-canvas');
    this.previewTitleEl = q(this.root, '#preview-title');
    this.previewMetaEl = q(this.root, '#preview-meta');
    this.toastEl = q(this.root, '#toast');
  }

  private getRuntime(tabId = this.activeTabId): TabRuntime {
    const rt = this.runtimes.get(tabId);
    if (!rt) throw new Error(`Tab runtime missing: ${tabId}`);
    return rt;
  }

  private ensureRuntime(def: TabKitDefinition): TabRuntime {
    const existing = this.runtimes.get(def.id);
    if (existing) return existing;

    const atlasSize = def.atlasSize ?? this.config.atlasSize;
    const layout = packTab(def.props, def.atlasPreset, atlasSize, this.config.watermarkSize);
    const hasEmissive = Object.values(def.palette).some((m) => Boolean(m.emissive));
    const starters = {
      albedo: generateStarterMapCanvas(layout, def.palette, 'albedo', false),
      colorId: generateStarterMapCanvas(layout, def.palette, 'color-id', false),
      normal: generateStarterMapCanvas(layout, def.palette, 'normal', false),
      depth: generateStarterMapCanvas(layout, def.palette, 'depth', false),
      orm: generateStarterMapCanvas(layout, def.palette, 'orm', false),
      emissive: hasEmissive ? generateStarterMapCanvas(layout, def.palette, 'emissive', false) : undefined,
    };

    const profileId = def.qualityProfile ?? this.activeQuality;
    const pbr = new TabPbrManager(
      { albedo: starters.albedo, normal: starters.normal, orm: starters.orm, emissive: starters.emissive },
      def.palette,
      atlasSize,
      QUALITY_PROFILES[profileId].flatShadingDefault,
    );
    pbr.onChange = () => {
      if (this.activeTabId === def.id) this.renderRightPanel();
    };

    const rt: TabRuntime = { def, layout, pbr, starters, hasEmissive };
    this.runtimes.set(def.id, rt);
    return rt;
  }

  private renderTabs(): void {
    const busy = Boolean(this.videoHandle);
    this.tabbarEl.innerHTML = this.tabs
      .map((tab) => {
        const active = tab.id === this.activeTabId ? ' active' : '';
        const badge = tab.badge ? `<span class="tab-badge">${esc(tab.badge)}</span>` : '';
        return `<button type="button" class="tab-button${active}" data-tab="${esc(tab.id)}" role="tab" ${busy ? 'disabled' : ''}>${esc(tab.title)}${badge}</button>`;
      })
      .join('');
  }

  private activateTab(tabId: string): void {
    const def = this.tabs.find((t) => t.id === tabId);
    if (!def) return;
    this.activeTabId = def.id;
    this.selectedIndex = 0;

    const rt = this.ensureRuntime(def);
    if (def.qualityProfile) {
      this.activeQuality = def.qualityProfile;
      this.viewport.setQualityProfile(def.qualityProfile);
      const sel = this.root.querySelector<HTMLSelectElement>('#quality-select');
      if (sel) sel.value = def.qualityProfile;
    }

    this.viewport.setTab(rt.layout, rt.pbr.material);
    this.viewport.setMode(this.viewMode);
    this.syncToolbarButtons();
    this.renderTabs();
    this.renderPropList();
    this.renderRightPanel();
    this.updateTelemetry();
  }

  private renderPropList(): void {
    const rt = this.getRuntime();
    const busy = Boolean(this.videoHandle);
    this.propCountEl.textContent = `${rt.layout.props.length} assets · ${rt.layout.atlasSize}²`;
    this.propListEl.innerHTML = rt.layout.props
      .map((prop, index) => {
        const active = index === this.selectedIndex ? ' active' : '';
        const rigBadge = prop.blueprint.mode === 'rigged' ? `<span class="rig-badge">RIG</span>` : '';
        const animBadge = (prop.blueprint.animations?.length ?? 0) > 0 ? `<span class="anim-badge">ANIM</span>` : '';
        return `
          <button type="button" class="prop-card${active}" data-prop="${index}" ${busy ? 'disabled' : ''} title="${esc(prop.blueprint.description ?? prop.blueprint.name)}">
            <div class="prop-row">
              <span class="prop-index">${esc(prop.cell.label)}</span>
              <span class="prop-name">${esc(prop.blueprint.name)}</span>
              ${rigBadge}${animBadge}
            </div>
            <div class="prop-meta">${prop.triangleCount.toLocaleString()} tris · ${prop.parts.length} parts · ${prop.fillPercent.toFixed(0)}% UV</div>
          </button>
        `;
      })
      .join('');
  }

  /** Lock navigation & export controls while recording video so capture never corrupts state. */
  private setRecordingUiLocked(locked: boolean): void {
    this.root.classList.toggle('is-recording', locked);
    this.renderTabs();
    this.renderPropList();
    const qSel = this.root.querySelector<HTMLSelectElement>('#quality-select');
    if (qSel) qSel.disabled = locked;
    this.root.querySelectorAll<HTMLButtonElement>('button[data-mode], button[data-cam], button[data-toggle]').forEach((b) => {
      b.disabled = locked;
    });
  }

  private renderPbrSlot(kind: PbrUploadKind, title: string, desc: string, filename: string | null, accept = 'image/*'): string {
    const loaded = filename ? `<span class="slot-file">${esc(filename)}</span>` : `<span class="slot-file muted">starter map active</span>`;
    return `
      <label class="pbr-slot" data-drop="${kind}">
        <div class="pbr-slot-head"><strong>${esc(title)}</strong>${loaded}</div>
        <div class="pbr-slot-desc">${esc(desc)}</div>
        <input type="file" accept="${accept}" data-upload="${kind}" hidden />
      </label>
    `;
  }

  private renderRightPanel(): void {
    const rt = this.getRuntime();
    const state: PbrState = rt.pbr.getState();
    const f = this.config.features;
    const estVideoSec = rt.layout.props.length * this.config.video.secondsPerAsset + this.config.video.secondsGroupFinale;

    this.rightContentEl.innerHTML = `
      <section class="panel-card">
        <div class="card-head">
          <div>
            <div class="eyebrow">NB3-FRIENDLY → GLTF 2.0</div>
            <h2>Material Maps</h2>
          </div>
          <button type="button" class="text-button" data-action="reset-pbr">Reset</button>
        </div>
        <p class="card-copy">Drop any single-purpose maps (e.g. from NB3). Missing channels fall back to the kit palette and export as standard <strong>Albedo + Normal + ORM</strong> for Godot, Unity, Unreal, Three.js &amp; Babylon.js.</p>
        <div class="slot-stack">
          ${this.renderPbrSlot('albedo', 'Albedo (Base Color · sRGB)', 'Flat unlit color map.', state.albedoName)}
          ${this.renderPbrSlot('normal', 'Normal (OpenGL +Y · Linear)', 'Tangent-space normal map.', state.normalName)}
          ${f.enableDepth ? this.renderPbrSlot('depth', 'Depth / Height (Optional · Helper)', 'Folds relief into Normal (+Y) & crevice AO.', state.depthName) : ''}
          <div class="prompt-label">Individual grayscale (recommended for NB3 · auto-packed to ORM)</div>
          <div class="mini-grid-3">
            <label class="mini-slot" data-drop="ao" title="Falls back to palette AO if empty"><span>AO (R)</span><small>${esc(state.aoName ?? 'palette')}</small><input type="file" accept="image/*" data-upload="ao" hidden /></label>
            <label class="mini-slot" data-drop="roughness" title="Falls back to palette roughness if empty"><span>Rough (G)</span><small>${esc(state.roughnessName ?? 'palette')}</small><input type="file" accept="image/*" data-upload="roughness" hidden /></label>
            <label class="mini-slot" data-drop="metalness" title="Falls back to palette metalness if empty"><span>Metal (B)</span><small>${esc(state.metalnessName ?? 'palette')}</small><input type="file" accept="image/*" data-upload="metalness" hidden /></label>
          </div>
          ${this.renderPbrSlot('orm', 'Packed ORM (Optional · Substance/Blender)', 'Overrides A/R/M channels if provided.', state.ormName)}
          ${f.enableEmissive ? this.renderPbrSlot('emissive', 'Emissive (Optional · sRGB)', 'Glowing lights/LEDs on black.', state.emissiveName) : ''}
        </div>
        <div class="slider-stack">
          <label class="check-row"><input type="checkbox" data-control="normal-flip" ${state.normalFlipY ? 'checked' : ''} /> Flip Normal Green (DirectX -Y → OpenGL +Y)</label>
          ${f.enableDepth ? `<label class="check-row"><input type="checkbox" data-control="depth-to-normal" ${state.depthToNormal ? 'checked' : ''} /> Fold Depth → glTF Normal (+Y)</label>` : ''}
          <label class="slider-row"><span>Normal Strength</span><span>${state.normalStrength.toFixed(2)}</span><input type="range" min="0" max="2.5" step="0.05" value="${state.normalStrength}" data-control="normal-strength" /></label>
          ${f.enableDepth && state.depthName ? `<label class="slider-row"><span>Depth → Normal Strength</span><span>${state.depthNormalStrength.toFixed(2)}</span><input type="range" min="0" max="2.0" step="0.05" value="${state.depthNormalStrength}" data-control="depth-normal-strength" /></label>` : ''}
          ${f.enableDepth && state.depthName ? `<label class="slider-row"><span>Depth → Crevice AO</span><span>${state.depthAoStrength.toFixed(2)}</span><input type="range" min="0" max="1.0" step="0.05" value="${state.depthAoStrength}" data-control="depth-ao-strength" /></label>` : ''}
          <label class="slider-row"><span>AO Intensity</span><span>${state.aoIntensity.toFixed(2)}</span><input type="range" min="0" max="2" step="0.05" value="${state.aoIntensity}" data-control="ao-intensity" /></label>
          <label class="slider-row"><span>Roughness Mult</span><span>${state.roughness.toFixed(2)}</span><input type="range" min="0" max="1" step="0.02" value="${state.roughness}" data-control="roughness" /></label>
          <label class="slider-row"><span>Metalness Mult</span><span>${state.metalness.toFixed(2)}</span><input type="range" min="0" max="1" step="0.02" value="${state.metalness}" data-control="metalness" /></label>
          ${f.enableEmissive ? `<label class="slider-row"><span>Emissive Intensity</span><span>${state.emissiveIntensity.toFixed(2)}</span><input type="range" min="0" max="4" step="0.05" value="${state.emissiveIntensity}" data-control="emissive-intensity" /></label>` : ''}
        </div>
      </section>

      <section class="panel-card">
        <div class="card-head">
          <div>
            <div class="eyebrow">ATLAS &amp; REFERENCES</div>
            <h2>UV Sheets (${rt.layout.atlasSize}²)</h2>
          </div>
          <span class="pill">${esc(rt.layout.preset.label)}</span>
        </div>
        <button type="button" class="primary-button full-width" data-action="open-preview">Open 2D Atlas Preview</button>
        <div class="mini-grid-2">
          <button type="button" class="secondary-button" data-action="dl-ref-albedo">Albedo PNG</button>
          <button type="button" class="secondary-button" data-action="dl-ref-color-id">Color-ID PNG</button>
          <button type="button" class="secondary-button" data-action="dl-ref-normal">Normal PNG</button>
          <button type="button" class="secondary-button" data-action="dl-ref-orm">ORM PNG</button>
        </div>
        <button type="button" class="ghost-button full-width" data-action="dl-manifest">Download UV Manifest JSON</button>
        ${f.enableRefPack ? `<button type="button" class="secondary-button full-width" data-action="dl-ref-pack">Download Ref Pack (.zip)</button>` : ''}
        ${
          f.enablePrompts
            ? `<div class="prompt-label">Copy NB3-friendly prompt (single maps)</div>
               <div class="mini-grid-3">
                 <button type="button" class="ghost-button" data-copy="albedo">Albedo</button>
                 <button type="button" class="ghost-button" data-copy="normal">Normal</button>
                 ${f.enableDepth ? `<button type="button" class="ghost-button" data-copy="depth">Depth</button>` : `<button type="button" class="ghost-button" data-copy="orm">ORM</button>`}
                 <button type="button" class="ghost-button" data-copy="roughness">Rough</button>
                 <button type="button" class="ghost-button" data-copy="metalness">Metal</button>
                 <button type="button" class="ghost-button" data-copy="ao">AO</button>
               </div>
               ${f.enableEmissive ? `<button type="button" class="ghost-button full-width" data-copy="emissive">Copy Emissive Prompt</button>` : ''}`
            : ''
        }
      </section>

      <section class="panel-card">
        <div class="card-head">
          <div>
            <div class="eyebrow">EXPORT</div>
            <h2>Game-Ready Bundle</h2>
          </div>
        </div>
        <div class="mini-grid-2">
          <label class="field-stack">
            <span>Resolution</span>
            <select data-control="export-res">
              <option value="512" ${this.exportResolution === 512 ? 'selected' : ''}>512² (Mobile)</option>
              <option value="1024" ${this.exportResolution === 1024 ? 'selected' : ''}>1024² (Standard)</option>
              <option value="2048" ${this.exportResolution === 2048 ? 'selected' : ''}>2048² (HD)</option>
              <option value="4096" ${this.exportResolution === 4096 ? 'selected' : ''}>4096² (Hero)</option>
            </select>
          </label>
          <label class="field-stack">
            <span>Texture Format</span>
            <select data-control="export-fmt">
              <option value="png" ${this.exportFormat === 'png' ? 'selected' : ''}>PNG (Lossless)</option>
              <option value="webp" ${this.exportFormat === 'webp' ? 'selected' : ''}>WebP (Compact)</option>
            </select>
          </label>
        </div>
        <div class="btn-stack">
          <button type="button" class="secondary-button" data-action="export-selected">Export Selected Asset (.glb)</button>
          <button type="button" class="secondary-button" data-action="export-tab">Export Full Kit (.glb)</button>
          <button type="button" class="primary-button" data-action="export-zip">Export Release Pack (.zip: GLBs + Textures + Guide)</button>
        </div>
        <div class="status-line" id="export-status">${esc(this.exportStatus || 'Ready · glTF 2.0 Metallic-Roughness')}</div>
      </section>

      ${
        f.enableVideo
          ? `<section class="panel-card">
               <div class="card-head">
                 <div>
                   <div class="eyebrow">SHOWCASE VIDEO</div>
                   <h2>WebM Renderer</h2>
                 </div>
                 <span class="pill">~${Math.round(estVideoSec)}s</span>
               </div>
               <div class="mini-grid-2">
                 <label class="field-stack">
                   <span>Resolution</span>
                   <select data-control="video-res" ${this.videoHandle ? 'disabled' : ''}>
                     <option value="720p" ${this.videoResolution === '720p' ? 'selected' : ''}>720p (1280×720)</option>
                     <option value="1080p" ${this.videoResolution === '1080p' ? 'selected' : ''}>1080p (1920×1080)</option>
                   </select>
                 </label>
                 <label class="field-stack">
                   <span>Frame Rate</span>
                   <select data-control="video-fps" ${this.videoHandle ? 'disabled' : ''}>
                     <option value="30" ${this.videoFps === 30 ? 'selected' : ''}>30 FPS</option>
                     <option value="60" ${this.videoFps === 60 ? 'selected' : ''}>60 FPS</option>
                   </select>
                 </label>
               </div>
               ${
                 this.videoHandle
                   ? `<div class="progress-track"><div class="progress-fill" style="width:${Math.round(this.videoProgress * 100)}%"></div></div>
                      <button type="button" class="danger-button full-width" data-action="video-cancel">Cancel Render</button>`
                   : `<button type="button" class="blue-button full-width" data-action="video-render">Render ${this.videoResolution} @ ${this.videoFps} FPS (.webm)</button>`
               }
               <div class="status-line">${esc(this.videoStatus || 'Solo orbit per asset + group finale sweep.')}</div>
             </section>`
          : ''
      }
    `;
  }

  private bindStaticEvents(): void {
    // Bug 7 fix: stop the browser from navigating away if a dropped image misses a slot
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      if (!(e.target as HTMLElement | null)?.closest?.('[data-drop]')) {
        e.preventDefault();
      }
    });

    this.tabbarEl.addEventListener('click', (e) => {
      if (this.videoHandle) return;
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tab]');
      if (btn?.dataset.tab) this.activateTab(btn.dataset.tab);
    });

    this.propListEl.addEventListener('click', (e) => {
      if (this.videoHandle) return;
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-prop]');
      if (!btn?.dataset.prop) return;
      this.selectedIndex = Number(btn.dataset.prop);
      this.viewport.setSelected(this.selectedIndex);
      this.renderPropList();
    });

    this.root.querySelector('#quality-select')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value as QualityProfileId;
      this.activeQuality = val;
      this.viewport.setQualityProfile(val);
      const profile = QUALITY_PROFILES[val];
      this.getRuntime().pbr.setFlatShading(profile.flatShadingDefault);
      this.syncToolbarButtons();
      this.showToast(`Quality profile: ${profile.label}`);
    });

    this.root.querySelectorAll<HTMLButtonElement>('button[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as ViewMode;
        this.viewMode = mode;
        this.viewport.setMode(mode);
        this.modeChipEl.textContent = mode === 'showcase' ? 'Showcase' : 'Inspector';
        this.root.querySelectorAll<HTMLButtonElement>('button[data-mode]').forEach((b) => {
          b.classList.toggle('active', b.dataset.mode === mode);
        });
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('button[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.viewport.applyCameraPreset(btn.dataset.cam as CameraPreset);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('button[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggle;
        if (key === 'checker') {
          this.checkerEnabled = !this.checkerEnabled;
          this.viewport.setChecker(this.checkerEnabled);
        } else if (key === 'wireframe') {
          this.wireframeEnabled = !this.wireframeEnabled;
          this.viewport.setWireframe(this.wireframeEnabled);
        } else if (key === 'flat') {
          const pbr = this.getRuntime().pbr;
          pbr.setFlatShading(!pbr.getState().flatShading);
        } else if (key === 'grid') {
          this.gridEnabled = !this.gridEnabled;
          this.viewport.setGridVisible(this.gridEnabled);
        } else if (key === 'scale') {
          this.scaleEnabled = !this.scaleEnabled;
          this.viewport.setScaleVisible(this.scaleEnabled);
        } else if (key === 'turntable') {
          this.turntableEnabled = !this.turntableEnabled;
          this.viewport.setTurntable(this.turntableEnabled);
        } else if (key === 'rigs') {
          this.rigsEnabled = !this.rigsEnabled;
          this.viewport.setAnimateRigs(this.rigsEnabled);
        } else if (key === 'neutral') {
          this.neutralStudio = !this.neutralStudio;
          this.viewport.setNeutralStudio(this.neutralStudio);
        }
        this.syncToolbarButtons();
      });
    });

    // Atlas modal events
    this.modalEl.querySelector('[data-close]')?.addEventListener('click', () => {
      this.modalEl.hidden = true;
    });
    this.modalEl.addEventListener('click', (e) => {
      if (e.target === this.modalEl) this.modalEl.hidden = true;
      const action = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]')?.dataset.action;
      if (action) void this.handleAction(action);
    });
    this.modalEl.querySelector('#preview-map-tabs')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-preview]');
      if (!btn?.dataset.preview) return;
      this.previewKind = btn.dataset.preview as StarterMapKind;
      this.modalEl.querySelectorAll<HTMLButtonElement>('button[data-preview]').forEach((b) => {
        b.classList.toggle('active', b.dataset.preview === this.previewKind);
      });
      this.drawPreview();
    });
    this.modalEl.querySelector('#chk-preview-labels')?.addEventListener('change', (e) => {
      this.previewLabels = (e.target as HTMLInputElement).checked;
      this.drawPreview();
    });
  }

  private bindRightPanelEvents(): void {
    this.rightContentEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const action = target.closest<HTMLButtonElement>('button[data-action]')?.dataset.action;
      if (action) {
        void this.handleAction(action);
        return;
      }
      const copyKey = target.closest<HTMLButtonElement>('button[data-copy]')?.dataset.copy;
      if (copyKey) {
        const rt = this.getRuntime();
        const prompts = buildTexturePrompts(rt.def, rt.layout);
        const text = prompts[copyKey as keyof typeof prompts];
        if (text) {
          void navigator.clipboard.writeText(text).then(
            () => this.showToast(`Copied ${copyKey.toUpperCase()} prompt to clipboard.`),
            () => this.showToast('Clipboard write blocked by browser.'),
          );
        }
      }
    });

    this.rightContentEl.addEventListener('change', (e) => {
      const target = e.target as HTMLInputElement | HTMLSelectElement;
      const upload = target.dataset.upload as PbrUploadKind | undefined;
      if (upload && target instanceof HTMLInputElement && target.files?.[0]) {
        void this.loadPbrFile(upload, target.files[0]);
        return;
      }
      const ctrl = target.dataset.control;
      if (ctrl === 'normal-flip' && target instanceof HTMLInputElement) {
        this.getRuntime().pbr.setNormalFlipY(target.checked);
      } else if (ctrl === 'depth-to-normal' && target instanceof HTMLInputElement) {
        this.getRuntime().pbr.setDepthToNormal(target.checked);
      } else if (ctrl === 'export-res') {
        this.exportResolution = Number(target.value) as ExportResolution;
      } else if (ctrl === 'export-fmt') {
        this.exportFormat = target.value as ExportFormat;
      } else if (ctrl === 'video-res') {
        this.videoResolution = target.value as VideoResolution;
        this.renderRightPanel();
      } else if (ctrl === 'video-fps') {
        this.videoFps = Number(target.value) as VideoFps;
        this.renderRightPanel();
      }
    });

    this.rightContentEl.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      const ctrl = target.dataset.control;
      if (!ctrl) return;
      const val = Number(target.value);
      const pbr = this.getRuntime().pbr;
      if (ctrl === 'normal-strength') pbr.setNormalStrength(val);
      else if (ctrl === 'depth-normal-strength') pbr.setDepthNormalStrength(val);
      else if (ctrl === 'depth-ao-strength') pbr.setDepthAoStrength(val);
      else if (ctrl === 'ao-intensity') pbr.setAoIntensity(val);
      else if (ctrl === 'roughness') pbr.setRoughness(val);
      else if (ctrl === 'metalness') pbr.setMetalness(val);
      else if (ctrl === 'emissive-intensity') pbr.setEmissiveIntensity(val);
      const label = target.closest('.slider-row')?.querySelectorAll('span')[1];
      if (label) label.textContent = val.toFixed(2);
    });

    this.rightContentEl.addEventListener('dragover', (e) => {
      if ((e.target as HTMLElement).closest('[data-drop]')) e.preventDefault();
    });
    this.rightContentEl.addEventListener('drop', (e) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>('[data-drop]');
      if (!slot?.dataset.drop) return;
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (file) void this.loadPbrFile(slot.dataset.drop as PbrUploadKind, file);
    });
  }

  private async loadPbrFile(kind: PbrUploadKind, file: File): Promise<void> {
    const pbr = this.getRuntime().pbr;
    try {
      if (kind === 'albedo') await pbr.loadAlbedo(file);
      else if (kind === 'normal') await pbr.loadNormal(file);
      else if (kind === 'depth') await pbr.loadDepth(file);
      else if (kind === 'orm') await pbr.loadOrm(file);
      else if (kind === 'emissive') await pbr.loadEmissive(file);
      else await pbr.loadIndividual(kind as IndividualChannel, file);
      this.showToast(`Loaded ${kind.toUpperCase()}: ${file.name}`);
    } catch (err) {
      this.showToast(formatError(err));
    }
  }

  private async handleAction(action: string): Promise<void> {
    const rt = this.getRuntime();
    try {
      switch (action) {
        case 'reset-pbr':
          rt.pbr.reset();
          this.showToast('Reset material to starter glTF 2.0 maps.');
          break;
        case 'open-preview':
          this.previewKind = 'albedo';
          this.modalEl.hidden = false;
          this.drawPreview();
          break;
        case 'dl-current-map':
          downloadCanvasPng(this.getStarterCanvas(rt, this.previewKind), `${rt.def.id}_${this.previewKind}_${rt.layout.atlasSize}.png`);
          break;
        case 'dl-ref-albedo':
          downloadCanvasPng(rt.starters.albedo, `${rt.def.id}_albedo_${rt.layout.atlasSize}.png`);
          break;
        case 'dl-ref-color-id':
          downloadCanvasPng(rt.starters.colorId, `${rt.def.id}_color_id_${rt.layout.atlasSize}.png`);
          break;
        case 'dl-ref-normal':
          downloadCanvasPng(rt.starters.normal, `${rt.def.id}_normal_gl_${rt.layout.atlasSize}.png`);
          break;
        case 'dl-ref-orm':
          downloadCanvasPng(rt.starters.orm, `${rt.def.id}_orm_${rt.layout.atlasSize}.png`);
          break;
        case 'dl-manifest':
          downloadJson(buildUvManifest(rt.def.id, rt.def.title, rt.layout), `${rt.def.id}_uv_manifest.json`);
          break;
        case 'dl-ref-pack':
          this.exportStatus = 'Building Reference Pack...';
          this.renderRightPanel();
          await exportReferencePackZip(rt.def, rt.layout, (lbl) => {
            this.exportStatus = lbl;
            const el = this.rightContentEl.querySelector('#export-status');
            if (el) el.textContent = lbl;
          });
          this.exportStatus = 'Reference Pack downloaded.';
          this.renderRightPanel();
          break;
        case 'export-selected': {
          const prop = rt.layout.props[this.selectedIndex];
          if (!prop) return;
          const res = await exportSelectedPropGlb(prop, rt.pbr.material, rt.def.id, this.exportResolution);
          this.exportStatus = `Saved ${res.filename}`;
          this.showToast(this.exportStatus);
          this.renderRightPanel();
          break;
        }
        case 'export-tab': {
          const res = await exportFullTabGlb(rt.layout, rt.pbr.material, rt.def.id, rt.def.title, this.exportResolution);
          this.exportStatus = `Saved ${res.filename}`;
          this.showToast(this.exportStatus);
          this.renderRightPanel();
          break;
        }
        case 'export-zip': {
          this.exportStatus = 'Preparing release pack...';
          this.renderRightPanel();
          const res = await exportReleaseZipBundle(
            rt.def,
            rt.layout,
            rt.pbr.material,
            this.exportResolution,
            this.exportFormat,
            (lbl) => {
              this.exportStatus = lbl;
              const el = this.rightContentEl.querySelector('#export-status');
              if (el) el.textContent = lbl;
            },
            rt.pbr.getUploadedDepthCanvas(),
          );
          this.exportStatus = `Saved ${res.filename}`;
          this.showToast(this.exportStatus);
          this.renderRightPanel();
          break;
        }
        case 'video-render':
          this.startVideoRender();
          break;
        case 'video-cancel':
          this.videoHandle?.cancel();
          break;
      }
    } catch (err) {
      this.exportStatus = formatError(err);
      this.showToast(this.exportStatus);
      this.renderRightPanel();
    }
  }

  private startVideoRender(): void {
    const rt = this.getRuntime();
    if (this.videoHandle) return;
    try {
      this.videoProgress = 0;
      this.videoStatus = `Starting ${this.videoResolution} @ ${this.videoFps} FPS...`;
      this.videoHandle = startShowcaseVideoRender(this.viewport, rt.layout, {
        resolution: this.videoResolution,
        fps: this.videoFps,
        secondsPerAsset: this.config.video.secondsPerAsset,
        secondsGroupFinale: this.config.video.secondsGroupFinale,
        fileBaseName: rt.def.id,
        onProgress: (label, ratio) => {
          this.videoStatus = label;
          this.videoProgress = ratio;
          const bar = this.rightContentEl.querySelector<HTMLElement>('.progress-fill');
          if (bar) bar.style.width = `${Math.round(ratio * 100)}%`;
        },
      });
      this.setRecordingUiLocked(true);
      this.renderRightPanel();
      void this.videoHandle.promise
        .then((res) => {
          this.videoHandle = null;
          this.setRecordingUiLocked(false);
          this.videoProgress = res.cancelled ? 0 : 1;
          this.videoStatus = res.cancelled ? 'Render cancelled.' : `Saved ${res.filename}`;
          this.showToast(this.videoStatus);
          this.renderRightPanel();
        })
        .catch((err) => {
          this.videoHandle = null;
          this.setRecordingUiLocked(false);
          this.videoStatus = formatError(err);
          this.showToast(this.videoStatus);
          this.renderRightPanel();
        });
    } catch (err) {
      this.videoHandle = null;
      this.videoStatus = formatError(err);
      this.showToast(this.videoStatus);
      this.renderRightPanel();
    }
  }

  private getStarterCanvas(rt: TabRuntime, kind: StarterMapKind): HTMLCanvasElement {
    if (kind === 'color-id') return rt.starters.colorId;
    if (kind === 'normal') return rt.starters.normal;
    if (kind === 'depth') return rt.starters.depth;
    if (kind === 'orm') return rt.starters.orm;
    if (kind === 'emissive' && rt.starters.emissive) return rt.starters.emissive;
    return rt.starters.albedo;
  }

  private drawPreview(): void {
    const rt = this.getRuntime();
    this.previewTitleEl.textContent = `${rt.def.title} — ${this.previewKind.toUpperCase()}`;
    this.previewMetaEl.textContent = `${rt.layout.atlasSize}×${rt.layout.atlasSize} · ${rt.layout.preset.label} · ${rt.layout.fillPercent.toFixed(1)}% UV fill`;
    renderAtlasPreview(this.previewCanvasEl, this.getStarterCanvas(rt, this.previewKind), rt.layout, this.previewLabels);
  }

  private syncToolbarButtons(): void {
    const flat = this.getRuntime().pbr.getState().flatShading;
    this.root.querySelectorAll<HTMLButtonElement>('button[data-toggle]').forEach((btn) => {
      const k = btn.dataset.toggle;
      const active =
        (k === 'checker' && this.checkerEnabled) ||
        (k === 'wireframe' && this.wireframeEnabled) ||
        (k === 'flat' && flat) ||
        (k === 'grid' && this.gridEnabled) ||
        (k === 'scale' && this.scaleEnabled) ||
        (k === 'turntable' && this.turntableEnabled) ||
        (k === 'rigs' && this.rigsEnabled) ||
        (k === 'neutral' && this.neutralStudio);
      btn.classList.toggle('active', active);
    });
  }

  private updateTelemetry(): void {
    const t = this.viewport.getTelemetry();
    const budget = this.viewport.getQualityProfile().maxRecommendedTabTris;
    const over = t.totalTriangles > budget;
    this.hudEl.innerHTML = `
      <span><b>${t.fps}</b> FPS</span>
      <span class="hud-sep">·</span>
      <span><b>${t.drawCalls}</b> draw calls</span>
      <span class="hud-sep">·</span>
      <span class="${over ? 'hud-warn' : ''}"><b>${t.totalTriangles.toLocaleString()}</b> / ${budget.toLocaleString()} tris</span>
      <span class="hud-sep">·</span>
      <span><b>${t.fillPercent.toFixed(1)}%</b> UV fill</span>
    `;
  }

  private showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true;
    }, 3400);
  }
}
