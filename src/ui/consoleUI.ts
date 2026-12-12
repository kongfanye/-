import type {
  AudioSpectrumData,
  CameraViewPreset,
  LightingPresetId,
  PerformanceMetrics,
  WishOrnamentData,
  WishOrnamentStyle,
} from '../types';
import { CHRISTMAS_TRACKS, type TrackId } from '../audio/synthEngine';

export interface ConsoleUIBindings {
  onSelectLightingPreset: (id: LightingPresetId) => void;
  onToggleMorph: () => number; // returns new target morph (0 or 1)
  onSetCameraPreset: (view: CameraViewPreset) => void;
  onReplayIntro: () => void;
  onToggleHandTracking: () => Promise<boolean>;
  onChangeSnowDensity: (val: number) => void;
  onChangeWindSpeed: (val: number) => void;
  onChangeWindAngleDeg: (deg: number) => void;
  onToggleAudioPlay: () => Promise<boolean>;
  onSelectTrack: (trackId: TrackId) => void;
  onToggleMuteSfx: () => boolean;
  onSubmitNewWish: (payload: {
    style: WishOrnamentStyle;
    message: string;
    author: string;
    colorHex: string;
    imageDataUrl?: string;
  }) => WishOrnamentData;
  onDeleteWish: (id: string) => void;
  onFocusWishOnTree: (wish: WishOrnamentData) => void;
  getWishes: () => WishOrnamentData[];
  onExport4KCard: (title: string, subtitle: string) => string;
}

export interface ConsoleUIController {
  updateTelemetry: (metrics: PerformanceMetrics, spectrum: AudioSpectrumData) => void;
  openWishCreator: () => void;
  openWishInspectCard: (wish: WishOrnamentData) => void;
  closeModals: () => void;
  setHandStatusText: (text: string, active: boolean) => void;
  syncMorphState: (targetMorph: number) => void;
  syncLightingPreset: (id: LightingPresetId) => void;
  showToast: (msg: string) => void;
  refreshWishList: () => void;
}

/**
 * Downscales an uploaded user image cleanly onto an offscreen canvas (max 480px)
 * so Polaroid textures look crisp while fitting comfortably inside localStorage.
 */
function resizeImageFileToDataUrl(file: File, maxDim = 480): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Image read failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function createAtelierConsoleUI(
  root: HTMLElement,
  bindings: ConsoleUIBindings
): ConsoleUIController {
  root.innerHTML = `
    <div id="ui-chrome-wrapper">
      <!-- Top Editorial Masthead, Telemetry & Audio Bar -->
      <header class="top-bar" id="top-masthead">
        <div class="brand-block">
          <h1 class="brand-title">NOËL LUMIÈRE</h1>
          <p class="brand-subtitle">BOTANICAL FIR · WINTER LIGHT ATELIER</p>
          <div class="telemetry-strip" id="telemetry-panel" aria-label="实时渲染性能监控">
            <span class="telemetry-metric"><strong id="tel-fps">60</strong> FPS</span>
            <span class="telemetry-metric"><strong id="tel-dc">47</strong> DC</span>
            <span class="telemetry-metric"><strong id="tel-tri">1.3M</strong> TRI</span>
          </div>
        </div>

        <div class="top-actions">
          <div class="audio-pill" id="audio-console-pill">
            <button type="button" class="icon-btn" id="btn-audio-toggle" aria-label="播放或暂停钟琴圣诞音乐">
              <span id="audio-play-icon">▶</span>
              <span id="audio-play-label">钟琴奏鸣</span>
            </button>
            <select class="track-select" id="select-audio-track" aria-label="选择圣诞曲目">
              ${CHRISTMAS_TRACKS.map((t) => `<option value="${t.id}">${t.title}</option>`).join('')}
            </select>
            <div class="fft-bars" id="fft-visualizer" aria-hidden="true">
              <span class="fft-bar"></span>
              <span class="fft-bar"></span>
              <span class="fft-bar"></span>
              <span class="fft-bar"></span>
              <span class="fft-bar"></span>
              <span class="fft-bar"></span>
            </div>
            <button type="button" class="icon-btn" id="btn-sfx-mute" title="开关交互音效" aria-label="开关交互音效">
              🔔
            </button>
          </div>

          <a
            href="/noel-lumiere-mobile.html"
            download="noel-lumiere-mobile.html"
            class="icon-btn is-active"
            id="top-btn-download-mobile"
            style="text-decoration:none"
            title="直接下载手机单文件离线版 (.html)"
          >📱 下载手机版</a>

          <a
            href="/noel-lumiere-3d.zip"
            download="noel-lumiere-3d.zip"
            class="icon-btn"
            id="top-btn-download-zip"
            style="text-decoration:none"
            title="直接下载完整工程源码压缩包 (.zip)"
          >📦 源码 (.zip)</a>

          <button type="button" class="icon-btn" id="btn-hide-ui" title="一键隐藏界面 (快捷键 H)" aria-label="隐藏控制台">
            隐藏 [H]
          </button>
        </div>
      </header>

      <!-- Floating Right Frosted-Glass Atelier Console -->
      <aside class="atelier-console is-mobile-minimized" id="atelier-console-panel" aria-label="场景交互控制台">
        <!-- 1. Lighting Presets -->
        <section class="console-section">
          <div class="section-header">
            <span class="section-label">光影氛围预设</span>
            <span class="section-hint" id="active-preset-hint">HEARTH</span>
          </div>
          <div class="preset-grid" id="lighting-preset-grid">
            <button type="button" class="preset-btn is-active" data-preset="hearth" id="btn-preset-hearth">
              <span class="preset-dot" style="background:#ffad57;color:#ffad57"></span>
              <span>暖金壁炉</span>
            </button>
            <button type="button" class="preset-btn" data-preset="aurora" id="btn-preset-aurora">
              <span class="preset-dot" style="background:#59e3c2;color:#59e3c2"></span>
              <span>北欧极光</span>
            </button>
            <button type="button" class="preset-btn" data-preset="vintage" id="btn-preset-vintage">
              <span class="preset-dot" style="background:#e85349;color:#e85349"></span>
              <span>复古红绿</span>
            </button>
            <button type="button" class="preset-btn" data-preset="frost" id="btn-preset-frost">
              <span class="preset-dot" style="background:#bfdcf8;color:#bfdcf8"></span>
              <span>冰晶银白</span>
            </button>
          </div>
        </section>

        <!-- 2. Galaxy Nebula Morph & Camera Choreography -->
        <section class="console-section">
          <div class="section-header">
            <span class="section-label">形态变换与镜头</span>
            <span class="section-hint" id="morph-state-hint">FIR TREE</span>
          </div>
          <button type="button" class="primary-action-btn" id="btn-morph-toggle">
            <span id="morph-btn-text">✦ 展开为银河螺旋星云</span>
            <span>↔</span>
          </button>
          <div class="chip-row">
            <button type="button" class="chip-btn" data-cam="panorama" id="btn-cam-panorama">全景</button>
            <button type="button" class="chip-btn" data-cam="closeup" id="btn-cam-closeup">松针特写</button>
            <button type="button" class="chip-btn" data-cam="star" id="btn-cam-star">树顶星</button>
            <button type="button" class="chip-btn" id="btn-replay-intro">开场运镜</button>
          </div>
          <button type="button" class="secondary-btn" id="btn-hand-gesture">
            ✋ 开启 AI 摄像头手势感应（可选）
          </button>
          <p class="status-caption" id="hand-status-caption">鼠标划过树枝拨动挂件 · 点击礼盒触发星尘与风铃</p>
        </section>

        <!-- 3. Snowfall & Curl-Noise Wind Controls -->
        <section class="console-section">
          <div class="section-header">
            <span class="section-label">风雪物理场</span>
            <button type="button" class="chip-btn" id="btn-toggle-telemetry" style="padding:2px 7px">性能面板</button>
          </div>

          <div class="slider-row">
            <div class="slider-top">
              <span>落雪密度</span>
              <span class="slider-val" id="val-snow-density">68%</span>
            </div>
            <input type="range" class="atelier-slider" id="slider-snow-density" min="0" max="100" value="68" />
          </div>

          <div class="slider-row">
            <div class="slider-top">
              <span>风力强度</span>
              <span class="slider-val" id="val-wind-speed">38%</span>
            </div>
            <input type="range" class="atelier-slider" id="slider-wind-speed" min="0" max="120" value="38" />
          </div>

          <div class="slider-row">
            <div class="slider-top">
              <span>风向角度</span>
              <span class="slider-val" id="val-wind-angle">20°</span>
            </div>
            <input type="range" class="atelier-slider" id="slider-wind-angle" min="0" max="360" value="20" />
          </div>
        </section>

        <!-- 4. Wish Ornament Workshop & 4K Photo Card Exporter -->
        <section class="console-section">
          <div class="section-header">
            <span class="section-label">心愿工坊 & 纪念贺卡</span>
            <span id="download-links-group" style="display:inline-flex;gap:4px">
              <a
                href="/noel-lumiere-mobile.html"
                download="noel-lumiere-mobile.html"
                class="chip-btn"
                id="link-download-mobile-html"
                style="padding:2px 7px;text-decoration:none;color:var(--accent-champagne)"
                title="下载手机端可直接离线打开的单文件 HTML"
              >📱 手机单文件</a>
              <a
                href="/noel-lumiere-3d.zip"
                download="noel-lumiere-3d.zip"
                class="chip-btn"
                id="link-download-source-zip"
                style="padding:2px 7px;text-decoration:none;color:var(--text-secondary)"
                title="下载完整工程源码压缩包 (.zip)"
              >⬇ 源码包</a>
            </span>
          </div>
          <div class="dual-btn-row">
            <button type="button" class="secondary-btn" id="btn-open-wish-modal">✦ 定制心愿挂件</button>
            <button type="button" class="secondary-btn" id="btn-enter-photo-mode">📷 4K 贺卡拍照</button>
          </div>
          <div class="wish-pills" id="saved-wish-pills" aria-label="树上已挂心愿列表"></div>
        </section>
      </aside>

      <!-- Mobile Compact Frosted-Glass Bottom Dock (<= 768px) -->
      <nav class="mobile-dock" id="mobile-bottom-dock" aria-label="移动端快捷工具栏">
        <button type="button" class="dock-btn" id="mob-btn-preset">光影</button>
        <button type="button" class="dock-btn" id="mob-btn-morph">星云</button>
        <button type="button" class="dock-btn" id="mob-btn-wish">许愿</button>
        <button type="button" class="dock-btn" id="mob-btn-photo">贺卡</button>
        <button type="button" class="dock-btn" id="mob-btn-drawer">控制台</button>
      </nav>
    </div>

    <!-- Restore UI Button when Chrome is Hidden -->
    <button type="button" class="icon-btn floating-restore-btn is-hidden" id="btn-restore-ui">
      显示控制台 [H]
    </button>

    <!-- 4K Photo / Greeting Card Mode Overlay -->
    <div class="photo-mode-overlay is-hidden" id="photo-mode-overlay">
      <div class="photo-frame-guide"></div>
      <div class="photo-watermark-preview">
        <div class="watermark-main" id="photo-watermark-title">愿凛冬散尽，星河长明</div>
        <div class="watermark-sub" id="photo-watermark-sub">NOËL LUMIÈRE · WINTER BLESSINGS 2026</div>
      </div>
      <div class="photo-shutter-bar">
        <input
          type="text"
          class="watermark-input"
          id="input-photo-watermark"
          maxlength="36"
          value="愿凛冬散尽，星河长明"
          placeholder="输入贺卡祝福水印…"
          aria-label="编辑贺卡祝福水印"
        />
        <button type="button" class="icon-btn is-active" id="btn-export-4k-png">
          ⬇ 导出 4K PNG 贺卡
        </button>
        <button type="button" class="icon-btn" id="btn-exit-photo-mode">
          返回场景
        </button>
      </div>
    </div>

    <!-- Wish Ornament Workshop Customizer Modal -->
    <div class="modal-backdrop is-hidden" id="modal-wish-creator" role="dialog" aria-modal="true" aria-labelledby="wish-creator-title">
      <div class="modal-card">
        <div class="modal-header">
          <h2 class="modal-title" id="wish-creator-title">心愿挂件工坊</h2>
          <button type="button" class="close-x" id="btn-close-wish-creator" aria-label="关闭">✕</button>
        </div>

        <div class="field-group">
          <span class="field-label">选择挂件器型</span>
          <div class="style-selector" id="wish-style-selector">
            <button type="button" class="style-option is-active" data-style="polaroid" id="opt-style-polaroid">复古拍立得</button>
            <button type="button" class="style-option" data-style="snowflake" id="opt-style-snowflake">水晶雪花</button>
            <button type="button" class="style-option" data-style="bauble" id="opt-style-bauble">琉璃彩球</button>
          </div>
        </div>

        <div class="field-group">
          <span class="field-label">釉色 / 星芒主调</span>
          <div class="color-swatches" id="wish-color-swatches">
            <button type="button" class="color-swatch is-active" data-color="#e5c384" style="background:#e5c384" aria-label="香槟金"></button>
            <button type="button" class="color-swatch" data-color="#b52834" style="background:#b52834" aria-label="复古绯红"></button>
            <button type="button" class="color-swatch" data-color="#9ad4f5" style="background:#9ad4f5" aria-label="冰晶蓝"></button>
            <button type="button" class="color-swatch" data-color="#48b88a" style="background:#48b88a" aria-label="极光翠"></button>
            <button type="button" class="color-swatch" data-color="#f2e6d5" style="background:#f2e6d5" aria-label="暖象牙"></button>
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="input-wish-message">冬夜祝福寄语</label>
          <textarea class="text-area" id="input-wish-message" maxlength="64" placeholder="写下你的圣诞心愿…">愿岁岁常欢愉，万事皆胜意</textarea>
        </div>

        <div class="dual-btn-row">
          <div class="field-group">
            <label class="field-label" for="input-wish-author">署名</label>
            <input type="text" class="text-input" id="input-wish-author" maxlength="20" value="冬夜旅人" />
          </div>
          <div class="field-group">
            <label class="field-label" for="input-wish-photo">上传留影（可选）</label>
            <input type="file" class="text-input" id="input-wish-photo" accept="image/*" style="padding:6px;font-size:0.70rem" />
          </div>
        </div>

        <button type="button" class="primary-action-btn" id="btn-submit-wish">
          <span>✦ 以星尘抛物线挂上冷杉枝头</span>
          <span>→</span>
        </button>
      </div>
    </div>

    <!-- Open Wish Card Inspection Modal (打开心愿卡片态) -->
    <div class="modal-backdrop is-hidden" id="modal-wish-inspect" role="dialog" aria-modal="true" aria-labelledby="wish-inspect-heading">
      <div class="wish-inspect-card">
        <div class="modal-header" style="width:100%">
          <h2 class="modal-title" id="wish-inspect-heading" style="font-size:1.02rem">枝头心愿寄语</h2>
          <button type="button" class="close-x" id="btn-close-wish-inspect" aria-label="关闭心愿卡片">✕</button>
        </div>

        <div class="polaroid-preview">
          <div class="polaroid-art" id="inspect-polaroid-art"></div>
          <div class="polaroid-caption-tag" id="inspect-style-badge">HEIRLOOM POLAROID</div>
        </div>

        <blockquote class="wish-quote" id="inspect-wish-quote"></blockquote>
        <div class="wish-meta" id="inspect-wish-meta"></div>

        <div class="dual-btn-row" style="width:100%">
          <button type="button" class="secondary-btn" id="btn-focus-wish-branch">定位枝头视角</button>
          <button type="button" class="secondary-btn" id="btn-delete-wish" style="color:var(--accent-danger)">摘下此心愿</button>
        </div>
      </div>
    </div>

    <!-- Saved 4K Card Long-Press Save Modal (for iOS / Android / WeChat Photos saving) -->
    <div class="modal-backdrop is-hidden" id="modal-saved-card" role="dialog" aria-modal="true" aria-labelledby="saved-card-heading">
      <div class="modal-card">
        <div class="modal-header">
          <h2 class="modal-title" id="saved-card-heading" style="font-size:1.05rem">4K 圣诞纪念贺卡已生成</h2>
          <button type="button" class="close-x" id="btn-close-saved-card" aria-label="关闭">✕</button>
        </div>
        <img class="saved-card-preview-img" id="img-saved-4k-card" alt="4K 圣诞纪念贺卡" />
        <p class="status-caption" style="text-align:center;color:var(--accent-champagne)">
          手机端请<strong>长按上方贺卡图片</strong>选择「保存到相册」；桌面端已自动触发 PNG 下载
        </p>
      </div>
    </div>

    <div class="atelier-toast" id="atelier-toast" role="status" aria-live="polite"></div>
  `;

  // Element lookups
  const chromeWrapper = document.getElementById('ui-chrome-wrapper')!;
  const consolePanel = document.getElementById('atelier-console-panel')!;
  const restoreBtn = document.getElementById('btn-restore-ui')!;
  const telemetryPanel = document.getElementById('telemetry-panel')!;
  const telFps = document.getElementById('tel-fps')!;
  const telDc = document.getElementById('tel-dc')!;
  const telTri = document.getElementById('tel-tri')!;
  const fftBars = Array.from(
    document.querySelectorAll<HTMLElement>('#fft-visualizer .fft-bar')
  );

  const audioToggleBtn = document.getElementById('btn-audio-toggle')!;
  const audioPlayIcon = document.getElementById('audio-play-icon')!;
  const audioPlayLabel = document.getElementById('audio-play-label')!;
  const trackSelect = document.getElementById('select-audio-track') as HTMLSelectElement;
  const sfxMuteBtn = document.getElementById('btn-sfx-mute')!;

  const presetBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#lighting-preset-grid .preset-btn')
  );
  const presetHint = document.getElementById('active-preset-hint')!;

  const morphToggleBtn = document.getElementById('btn-morph-toggle')!;
  const morphBtnText = document.getElementById('morph-btn-text')!;
  const morphStateHint = document.getElementById('morph-state-hint')!;
  const handBtn = document.getElementById('btn-hand-gesture')!;
  const handCaption = document.getElementById('hand-status-caption')!;

  const savedWishPills = document.getElementById('saved-wish-pills')!;
  const wishCreatorModal = document.getElementById('modal-wish-creator')!;
  const wishInspectModal = document.getElementById('modal-wish-inspect')!;
  const photoOverlay = document.getElementById('photo-mode-overlay')!;
  const watermarkInput = document.getElementById('input-photo-watermark') as HTMLInputElement;
  const watermarkTitle = document.getElementById('photo-watermark-title')!;
  const toastEl = document.getElementById('atelier-toast')!;

  const mobBtnPreset = document.getElementById('mob-btn-preset')!;
  const mobBtnMorph = document.getElementById('mob-btn-morph')!;
  const mobBtnWish = document.getElementById('mob-btn-wish')!;
  const mobBtnPhoto = document.getElementById('mob-btn-photo')!;
  const mobBtnDrawer = document.getElementById('mob-btn-drawer')!;

  let uiHidden = false;
  let photoModeActive = false;
  let mobileDrawerOpen = false;
  let activePresetOrderIdx = 0;
  const presetOrder: LightingPresetId[] = ['hearth', 'aurora', 'vintage', 'frost'];

  let selectedStyle: WishOrnamentStyle = 'polaroid';
  let selectedColor = '#e5c384';
  let uploadedImageDataUrl: string | undefined;
  let currentInspectedWish: WishOrnamentData | null = null;
  let toastTimer: number | null = null;

  const showToast = (msg: string) => {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('is-visible');
    }, 2900);
  };

  const setChromeHidden = (hidden: boolean) => {
    uiHidden = hidden;
    chromeWrapper.classList.toggle('ui-chrome-hidden', hidden);
    restoreBtn.classList.toggle('is-hidden', !hidden || photoModeActive);
  };

  document.getElementById('btn-hide-ui')!.addEventListener('click', () => {
    setChromeHidden(true);
  });
  restoreBtn.addEventListener('click', () => {
    setChromeHidden(false);
  });

  window.addEventListener('keydown', (ev) => {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (ev.key === 'h' || ev.key === 'H') {
      if (photoModeActive) return;
      setChromeHidden(!uiHidden);
    } else if (ev.key === 'Escape') {
      closeModals();
      if (photoModeActive) exitPhotoMode();
    }
  });

  // Audio Controls
  audioToggleBtn.addEventListener('click', async () => {
    const isPlaying = await bindings.onToggleAudioPlay();
    audioToggleBtn.classList.toggle('is-active', isPlaying);
    audioPlayIcon.textContent = isPlaying ? '❚❚' : '▶';
    audioPlayLabel.textContent = isPlaying ? '演奏中' : '钟琴奏鸣';
  });

  trackSelect.addEventListener('change', () => {
    bindings.onSelectTrack(trackSelect.value as TrackId);
    showToast(`已切换曲目：《${trackSelect.options[trackSelect.selectedIndex].text}》`);
  });

  sfxMuteBtn.addEventListener('click', () => {
    const muted = bindings.onToggleMuteSfx();
    sfxMuteBtn.textContent = muted ? '🔕' : '🔔';
    showToast(muted ? '交互音效已静音' : '交互音效已开启');
  });

  // Lighting Presets
  const syncLightingPreset = (id: LightingPresetId) => {
    activePresetOrderIdx = Math.max(0, presetOrder.indexOf(id));
    presetHint.textContent = id.toUpperCase();
    presetBtns.forEach((b) => {
      b.classList.toggle('is-active', b.dataset.preset === id);
    });
  };

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.preset as LightingPresetId;
      syncLightingPreset(id);
      bindings.onSelectLightingPreset(id);
    });
  });

  // Galaxy Morph & Camera Presets
  const syncMorphState = (targetMorph: number) => {
    const isNebula = targetMorph > 0.5;
    morphToggleBtn.classList.toggle('is-active', isNebula);
    mobBtnMorph.classList.toggle('is-active', isNebula);
    morphStateHint.textContent = isNebula ? 'GALAXY NEBULA' : 'FIR TREE';
    morphBtnText.textContent = isNebula
      ? '✦ 聚合归位实景冷杉'
      : '✦ 展开为银河螺旋星云';
  };

  morphToggleBtn.addEventListener('click', () => {
    const next = bindings.onToggleMorph();
    syncMorphState(next);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.cam as CameraViewPreset;
      bindings.onSetCameraPreset(view);
    });
  });

  document.getElementById('btn-replay-intro')!.addEventListener('click', () => {
    bindings.onReplayIntro();
    showToast('正在演绎 3 秒环绕升起开场运镜…');
  });

  handBtn.addEventListener('click', async () => {
    const enabled = await bindings.onToggleHandTracking();
    handBtn.classList.toggle('is-active', enabled);
    handBtn.textContent = enabled
      ? '✋ 关闭 AI 摄像头手势感应'
      : '✋ 开启 AI 摄像头手势感应（可选）';
  });

  // Telemetry Toggle & Wind/Snow Sliders
  document.getElementById('btn-toggle-telemetry')!.addEventListener('click', () => {
    telemetryPanel.classList.toggle('is-hidden');
  });

  const snowSlider = document.getElementById('slider-snow-density') as HTMLInputElement;
  const snowVal = document.getElementById('val-snow-density')!;
  snowSlider.addEventListener('input', () => {
    const v = Number(snowSlider.value);
    snowVal.textContent = `${v}%`;
    bindings.onChangeSnowDensity(v / 100);
  });

  const windSlider = document.getElementById('slider-wind-speed') as HTMLInputElement;
  const windVal = document.getElementById('val-wind-speed')!;
  windSlider.addEventListener('input', () => {
    const v = Number(windSlider.value);
    windVal.textContent = `${v}%`;
    bindings.onChangeWindSpeed(v / 100);
  });

  const angleSlider = document.getElementById('slider-wind-angle') as HTMLInputElement;
  const angleVal = document.getElementById('val-wind-angle')!;
  angleSlider.addEventListener('input', () => {
    const deg = Number(angleSlider.value);
    angleVal.textContent = `${deg}°`;
    bindings.onChangeWindAngleDeg(deg);
  });

  // Wish Workshop Customizer Modal
  const refreshWishList = () => {
    const wishes = bindings.getWishes();
    savedWishPills.innerHTML = '';
    wishes.forEach((w) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'wish-pill-chip';
      const icon = w.style === 'polaroid' ? '🖼' : w.style === 'snowflake' ? '❄' : '✦';
      const label = w.message.length > 10 ? `${w.message.slice(0, 10)}…` : w.message;
      chip.textContent = `${icon} ${label}`;
      chip.addEventListener('click', () => {
        openWishInspectCard(w);
      });
      savedWishPills.appendChild(chip);
    });
  };

  const openWishCreator = () => {
    wishInspectModal.classList.add('is-hidden');
    wishCreatorModal.classList.remove('is-hidden');
  };

  const openWishInspectCard = (wish: WishOrnamentData) => {
    currentInspectedWish = wish;
    wishCreatorModal.classList.add('is-hidden');

    const artBox = document.getElementById('inspect-polaroid-art')!;
    artBox.innerHTML = '';
    if (wish.imageDataUrl) {
      const img = document.createElement('img');
      img.src = wish.imageDataUrl;
      img.alt = wish.message;
      artBox.appendChild(img);
    } else {
      // Render a bespoke gold-foil & midnight starry botanical fir art print canvas
      const artCanvas = document.createElement('canvas');
      artCanvas.width = 320;
      artCanvas.height = 320;
      artCanvas.style.width = '100%';
      artCanvas.style.height = '100%';
      const actx = artCanvas.getContext('2d')!;
      const bg = actx.createLinearGradient(0, 0, 0, 320);
      bg.addColorStop(0, '#091322');
      bg.addColorStop(0.65, '#13263e');
      bg.addColorStop(1, '#1d3550');
      actx.fillStyle = bg;
      actx.fillRect(0, 0, 320, 320);

      // Soft snow hills at bottom
      actx.fillStyle = 'rgba(216, 228, 242, 0.16)';
      actx.beginPath();
      actx.ellipse(160, 315, 210, 48, 0, 0, Math.PI * 2);
      actx.fill();

      // Golden starfield & constellation lines
      const accent = wish.colorHex || '#e5c384';
      actx.fillStyle = accent;
      for (let i = 0; i < 42; i++) {
        const sx = (i * 73 + 19) % 300 + 10;
        const sy = (i * 53 + 11) % 240 + 12;
        const sr = (i % 3 === 0 ? 1.9 : 1.1);
        actx.globalAlpha = 0.35 + (i % 5) * 0.14;
        actx.beginPath();
        actx.arc(sx, sy, sr, 0, Math.PI * 2);
        actx.fill();
      }
      actx.globalAlpha = 1.0;

      // Minimalist gold-foil botanical fir silhouette & Moravian star topper
      actx.strokeStyle = accent;
      actx.lineWidth = 1.8;
      for (let tier = 0; tier < 7; tier++) {
        const ty = 104 + tier * 24;
        const span = 18 + tier * 12;
        actx.beginPath();
        actx.moveTo(160, ty - 10);
        actx.quadraticCurveTo(160 - span * 0.5, ty + 6, 160 - span, ty + 4);
        actx.moveTo(160, ty - 10);
        actx.quadraticCurveTo(160 + span * 0.5, ty + 6, 160 + span, ty + 4);
        actx.stroke();
      }

      // 8-point geometric star crest at (160, 74)
      actx.fillStyle = accent;
      actx.beginPath();
      for (let p = 0; p < 16; p++) {
        const r = p % 2 === 0 ? 22 : 7;
        const a = (p / 16) * Math.PI * 2 - Math.PI * 0.5;
        const x = 160 + Math.cos(a) * r;
        const y = 74 + Math.sin(a) * r;
        if (p === 0) actx.moveTo(x, y);
        else actx.lineTo(x, y);
      }
      actx.closePath();
      actx.fill();

      artBox.appendChild(artCanvas);
    }

    const badgeMap: Record<WishOrnamentStyle, string> = {
      polaroid: 'VINTAGE POLAROID · WISH',
      snowflake: 'CRYSTAL SNOWFLAKE · WISH',
      bauble: 'HEIRLOOM BAUBLE · WISH',
    };
    document.getElementById('inspect-style-badge')!.textContent = badgeMap[wish.style];
    document.getElementById('inspect-wish-quote')!.textContent = `“${wish.message}”`;
    const dateStr = new Date(wish.createdAt).toLocaleDateString('zh-CN');
    document.getElementById('inspect-wish-meta')!.textContent =
      `— ${wish.author} · ${dateStr}`;

    wishInspectModal.classList.remove('is-hidden');
  };

  const savedCardModal = document.getElementById('modal-saved-card')!;
  const savedCardImg = document.getElementById('img-saved-4k-card') as HTMLImageElement;
  const downloadGroup = document.getElementById('download-links-group');
  const topDlMobile = document.getElementById('top-btn-download-mobile');
  const topDlZip = document.getElementById('top-btn-download-zip');
  if (
    window.location.protocol === 'file:' ||
    window.location.hostname.endsWith('github.io') ||
    (window as unknown as { __STANDALONE_SINGLE_FILE__?: boolean }).__STANDALONE_SINGLE_FILE__
  ) {
    if (downloadGroup) downloadGroup.style.display = 'none';
    if (topDlMobile) topDlMobile.style.display = 'none';
    if (topDlZip) topDlZip.style.display = 'none';
  }

  const closeModals = () => {
    wishCreatorModal.classList.add('is-hidden');
    wishInspectModal.classList.add('is-hidden');
    savedCardModal.classList.add('is-hidden');
  };

  document.getElementById('btn-open-wish-modal')!.addEventListener('click', openWishCreator);
  document.getElementById('btn-close-wish-creator')!.addEventListener('click', closeModals);
  document.getElementById('btn-close-wish-inspect')!.addEventListener('click', closeModals);
  document.getElementById('btn-close-saved-card')!.addEventListener('click', closeModals);

  wishCreatorModal.addEventListener('click', (ev) => {
    if (ev.target === wishCreatorModal) closeModals();
  });
  wishInspectModal.addEventListener('click', (ev) => {
    if (ev.target === wishInspectModal) closeModals();
  });
  savedCardModal.addEventListener('click', (ev) => {
    if (ev.target === savedCardModal) closeModals();
  });

  document.querySelectorAll<HTMLButtonElement>('#wish-style-selector .style-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedStyle = btn.dataset.style as WishOrnamentStyle;
      document
        .querySelectorAll('#wish-style-selector .style-option')
        .forEach((b) => b.classList.toggle('is-active', b === btn));
    });
  });

  document.querySelectorAll<HTMLButtonElement>('#wish-color-swatches .color-swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      selectedColor = sw.dataset.color || '#e5c384';
      document
        .querySelectorAll('#wish-color-swatches .color-swatch')
        .forEach((b) => b.classList.toggle('is-active', b === sw));
    });
  });

  const photoInput = document.getElementById('input-wish-photo') as HTMLInputElement;
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files?.[0];
    if (!file) {
      uploadedImageDataUrl = undefined;
      return;
    }
    try {
      uploadedImageDataUrl = await resizeImageFileToDataUrl(file);
      showToast('照片已载入，将印制于心愿挂件之上');
    } catch {
      showToast('读取图片失败，请重试');
    }
  });

  document.getElementById('btn-submit-wish')!.addEventListener('click', () => {
    const msgEl = document.getElementById('input-wish-message') as HTMLTextAreaElement;
    const authorEl = document.getElementById('input-wish-author') as HTMLInputElement;

    bindings.onSubmitNewWish({
      style: selectedStyle,
      message: msgEl.value,
      author: authorEl.value,
      colorHex: selectedColor,
      imageDataUrl: uploadedImageDataUrl,
    });

    uploadedImageDataUrl = undefined;
    photoInput.value = '';
    closeModals();
    refreshWishList();
    showToast('✦ 心愿已化作星尘抛物线飞向冷杉枝头');
  });

  document.getElementById('btn-focus-wish-branch')!.addEventListener('click', () => {
    if (!currentInspectedWish) return;
    bindings.onFocusWishOnTree(currentInspectedWish);
    closeModals();
  });

  document.getElementById('btn-delete-wish')!.addEventListener('click', () => {
    if (!currentInspectedWish) return;
    bindings.onDeleteWish(currentInspectedWish.id);
    currentInspectedWish = null;
    closeModals();
    refreshWishList();
    showToast('已从枝头摘下该心愿挂件');
  });

  // 4K Photo / Greeting Card Mode
  const enterPhotoMode = () => {
    photoModeActive = true;
    closeModals();
    setChromeHidden(true);
    restoreBtn.classList.add('is-hidden');
    photoOverlay.classList.remove('is-hidden');
  };

  const exitPhotoMode = () => {
    photoModeActive = false;
    photoOverlay.classList.add('is-hidden');
    setChromeHidden(false);
  };

  document.getElementById('btn-enter-photo-mode')!.addEventListener('click', enterPhotoMode);
  document.getElementById('btn-exit-photo-mode')!.addEventListener('click', exitPhotoMode);

  watermarkInput.addEventListener('input', () => {
    watermarkTitle.textContent = watermarkInput.value || ' ';
  });

  document.getElementById('btn-export-4k-png')!.addEventListener('click', () => {
    showToast('正在离线光栅化 4K (3840×2160) 超清纪念贺卡…');
    window.setTimeout(() => {
      try {
        const dataUrl = bindings.onExport4KCard(
          watermarkInput.value,
          'NOËL LUMIÈRE · WINTER BLESSINGS 2026'
        );
        const isMobileTouch =
          window.matchMedia('(max-width: 820px)').matches ||
          /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
        if (isMobileTouch) {
          savedCardImg.src = dataUrl;
          savedCardModal.classList.remove('is-hidden');
          showToast('✓ 贺卡已生成，长按图片即可保存至手机相册');
        } else {
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `noel-lumiere-4k-card-${Date.now()}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          showToast('✓ 已导出 4K (3840×2160) PNG 圣诞贺卡');
        }
      } catch {
        showToast('导出贺卡失败，请重试');
      }
    }, 40);
  });

  // Mobile Dock Quick Actions
  mobBtnPreset.addEventListener('click', () => {
    activePresetOrderIdx = (activePresetOrderIdx + 1) % presetOrder.length;
    const nextId = presetOrder[activePresetOrderIdx];
    syncLightingPreset(nextId);
    bindings.onSelectLightingPreset(nextId);
    const names: Record<LightingPresetId, string> = {
      hearth: '暖金壁炉',
      aurora: '北欧极光',
      vintage: '复古红绿',
      frost: '冰晶银白',
    };
    showToast(`光影预设：${names[nextId]}`);
  });

  mobBtnMorph.addEventListener('click', () => {
    const next = bindings.onToggleMorph();
    syncMorphState(next);
  });

  mobBtnWish.addEventListener('click', openWishCreator);
  mobBtnPhoto.addEventListener('click', enterPhotoMode);

  mobBtnDrawer.addEventListener('click', () => {
    mobileDrawerOpen = !mobileDrawerOpen;
    consolePanel.classList.toggle('is-mobile-minimized', !mobileDrawerOpen);
    mobBtnDrawer.classList.toggle('is-active', mobileDrawerOpen);
  });

  refreshWishList();

  let lastDomUpdate = 0;
  const updateTelemetry = (metrics: PerformanceMetrics, spectrum: AudioSpectrumData) => {
    const now = performance.now();
    // Update FFT visualizer bars at ~25Hz
    if (now - lastDomUpdate > 42) {
      lastDomUpdate = now;
      telFps.textContent = String(metrics.fps);
      telDc.textContent = String(metrics.drawCalls);
      const triStr =
        metrics.triangles >= 1_000_000
          ? `${(metrics.triangles / 1_000_000).toFixed(2)}M`
          : `${Math.round(metrics.triangles / 1000)}K`;
      telTri.textContent = triStr;

      const bands = [
        spectrum.bass,
        (spectrum.bass + spectrum.lowMid) * 0.5,
        spectrum.lowMid,
        spectrum.highMid,
        (spectrum.highMid + spectrum.treble) * 0.5,
        spectrum.treble,
      ];
      for (let i = 0; i < fftBars.length; i++) {
        const pct = Math.round(Math.max(14, Math.min(100, bands[i] * 100)));
        fftBars[i].style.height = `${pct}%`;
      }
    }
  };

  return {
    updateTelemetry,
    openWishCreator,
    openWishInspectCard,
    closeModals,
    setHandStatusText: (text, active) => {
      handCaption.textContent = text;
      handBtn.classList.toggle('is-active', active);
    },
    syncMorphState,
    syncLightingPreset,
    showToast,
    refreshWishList,
  };
}
