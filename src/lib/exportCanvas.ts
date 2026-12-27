import {
  ASSET_URLS,
  ROOM_PROFILES,
  SUBJECT_COLORS,
  type DaySummary,
  type RoomId,
} from '../shared/types.ts';
import { formatDateLong, formatDurationCompact } from '../shared/ist.ts';

export type ExportMode = 'quests' | 'study';
export type ExportTheme = 'pastel' | 'starry' | 'paper';

interface ThemeStyle {
  bg: string;
  bgImage: string | null;
  cropFraction: number;
  ink: string;
  muted: string;
  subtle: string;
  panel: string;
  border: string;
  track: string;
  accent: string;
  checkBg: string;
  checkInk: string;
}

function getThemeStyle(theme: ExportTheme, roomId: RoomId): ThemeStyle {
  const userAccent = ROOM_PROFILES[roomId].accentHex;
  if (theme === 'starry') {
    return {
      bg: '#162038',
      bgImage: ASSET_URLS.exportStarry,
      cropFraction: 0.08,
      ink: '#F8F5EE',
      muted: '#CBD5E8',
      subtle: '#94A3B8',
      panel: 'rgba(13, 21, 39, 0.56)',
      border: 'rgba(232, 207, 152, 0.28)',
      track: 'rgba(248, 245, 238, 0.16)',
      accent: '#E8CF98',
      checkBg: '#E8CF98',
      checkInk: '#162038',
    };
  }
  if (theme === 'pastel') {
    return {
      bg: '#FAF3EF',
      bgImage: ASSET_URLS.exportPastel,
      cropFraction: 0.08,
      ink: '#2E2528',
      muted: '#6E5A60',
      subtle: '#8C767C',
      panel: 'rgba(255, 252, 250, 0.78)',
      border: 'rgba(158, 66, 96, 0.18)',
      track: 'rgba(158, 66, 96, 0.12)',
      accent: '#9E4260',
      checkBg: '#9E4260',
      checkInk: '#FFFFFF',
    };
  }
  return {
    bg: '#F8F7F4',
    bgImage: null,
    cropFraction: 0,
    ink: '#1E2028',
    muted: '#625F58',
    subtle: '#8B877E',
    panel: '#FFFFFF',
    border: '#E5E1D8',
    track: '#ECE9E1',
    accent: userAccent,
    checkBg: '#2D6A4F',
    checkInk: '#FFFFFF',
  };
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(url: string): Promise<HTMLImageElement | null> {
  const existing = imageCache.get(url);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imageCache.set(url, promise);
  return promise;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    } else {
      current = test;
    }
  }
  if (current) {
    let finalLine = current;
    if (lines.length === maxLines - 1 && words.join(' ') !== [...lines, current].join(' ')) {
      while (ctx.measureText(`${finalLine}…`).width > maxWidth && finalLine.length > 0) {
        finalLine = finalLine.slice(0, -1);
      }
      finalLine = `${finalLine.trimEnd()}…`;
    }
    lines.push(finalLine);
  }
  return lines;
}

export async function renderExportCard(
  canvas: HTMLCanvasElement,
  params: {
    mode: ExportMode;
    theme: ExportTheme;
    summary: DaySummary;
  },
): Promise<void> {
  const { mode, theme, summary } = params;
  const profile = ROOM_PROFILES[summary.roomId];
  const style = getThemeStyle(theme, summary.roomId);

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const [bgImg, avatarImg] = await Promise.all([
    style.bgImage ? loadImage(style.bgImage) : Promise.resolve(null),
    loadImage(profile.avatarUrl),
  ]);

  const width = 1080;
  const pad = 76;
  const innerW = width - pad * 2;
  const dpr = 2;

  const questItems = summary.quests.slice(0, 10);
  const overflowCount = Math.max(0, summary.quests.length - questItems.length);

  // Compute dynamic card height for crisp Discord framing
  let height = 820;
  if (mode === 'quests') {
    const rowEstimate = Math.max(questItems.length, 1) * 58;
    height = Math.max(760, 420 + rowEstimate + (overflowCount > 0 ? 44 : 0) + 96);
  } else {
    height = 780;
  }

  canvas.width = width * dpr;
  canvas.height = height * dpr;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  // Base background
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, width, height);

  // Cover watercolor / starry artwork cleanly (cropping outer deckle frame)
  if (bgImg) {
    const cropX = bgImg.width * style.cropFraction;
    const cropY = bgImg.height * style.cropFraction;
    const srcW = bgImg.width - cropX * 2;
    const srcH = bgImg.height - cropY * 2;
    const scale = Math.max(width / srcW, height / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const drawX = (width - drawW) / 2;
    const drawY = (height - drawH) / 2;
    ctx.drawImage(bgImg, cropX, cropY, srcW, srcH, drawX, drawY, drawW, drawH);

    // Subtle measured wash for 4.5:1+ contrast across center
    ctx.fillStyle = theme === 'starry' ? 'rgba(13, 21, 39, 0.28)' : 'rgba(255, 250, 246, 0.22)';
    ctx.fillRect(0, 0, width, height);
  } else {
    // Minimal paper hairline frame
    ctx.strokeStyle = style.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 28, width - 56, height - 56);
  }

  // Translucent journal panel for legibility
  const panelX = pad - 12;
  const panelY = 58;
  const panelW = innerW + 24;
  const panelH = height - 116;
  roundRectPath(ctx, panelX, panelY, panelW, panelH, 24);
  ctx.fillStyle = style.panel;
  ctx.fill();
  ctx.strokeStyle = style.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Header row: Avatar + Name + IST Date
  const contentX = pad + 30;
  const contentW = innerW - 60;
  let y = panelY + 48;

  if (avatarImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(contentX + 34, y + 34, 34, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    // Zoom slightly into the square risograph emblem so paper edge is hidden
    const avCrop = avatarImg.width * 0.14;
    ctx.drawImage(
      avatarImg,
      avCrop,
      avCrop,
      avatarImg.width - avCrop * 2,
      avatarImg.height - avCrop * 2,
      contentX,
      y,
      68,
      68,
    );
    ctx.restore();
    ctx.beginPath();
    ctx.arc(contentX + 34, y + 34, 34, 0, Math.PI * 2);
    ctx.strokeStyle = style.border;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const textStartX = avatarImg ? contentX + 88 : contentX;
  ctx.fillStyle = style.subtle;
  ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    mode === 'quests' ? 'Daily Quest Log · IST' : 'Daily Study Time · IST',
    textStartX,
    y + 24,
  );

  ctx.fillStyle = style.ink;
  ctx.font = '700 38px "Fraunces", Georgia, serif';
  ctx.fillText(profile.name, textStartX, y + 66);

  // Date right-aligned
  ctx.textAlign = 'right';
  ctx.fillStyle = style.muted;
  ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(formatDateLong(summary.dateKey), contentX + contentW, y + 48);
  ctx.textAlign = 'left';

  y += 108;

  // Hairline divider
  ctx.strokeStyle = style.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(contentX, y);
  ctx.lineTo(contentX + contentW, y);
  ctx.stroke();
  y += 40;

  if (mode === 'quests') {
    const pct = summary.questsTotal > 0 ? summary.questsCompleted / summary.questsTotal : 0;

    // Big completion metric
    ctx.fillStyle = style.ink;
    ctx.font = '600 54px "IBM Plex Mono", monospace';
    const fractionText = `${summary.questsCompleted}/${summary.questsTotal}`;
    ctx.fillText(fractionText, contentX, y + 40);

    const fracW = ctx.measureText(fractionText).width;
    ctx.fillStyle = style.muted;
    ctx.font = '500 26px "Fraunces", Georgia, serif';
    ctx.fillText('quests completed', contentX + fracW + 18, y + 36);

    ctx.textAlign = 'right';
    ctx.fillStyle = style.accent;
    ctx.font = '600 28px "IBM Plex Mono", monospace';
    ctx.fillText(`${Math.round(pct * 100)}%`, contentX + contentW, y + 36);
    ctx.textAlign = 'left';

    y += 66;

    // Progress bar
    roundRectPath(ctx, contentX, y, contentW, 16, 8);
    ctx.fillStyle = style.track;
    ctx.fill();
    if (pct > 0) {
      roundRectPath(ctx, contentX, y, Math.max(16, contentW * pct), 16, 8);
      ctx.fillStyle = style.accent;
      ctx.fill();
    }

    y += 48;

    // Quest checklist
    if (questItems.length === 0) {
      ctx.fillStyle = style.muted;
      ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('No quests logged for this date yet.', contentX, y + 30);
    } else {
      for (const q of questItems) {
        const boxSize = 26;
        roundRectPath(ctx, contentX, y + 4, boxSize, boxSize, 7);
        if (q.completed) {
          ctx.fillStyle = style.checkBg;
          ctx.fill();
          ctx.strokeStyle = style.checkInk;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(contentX + 7, y + 17);
          ctx.lineTo(contentX + 12, y + 22);
          ctx.lineTo(contentX + 20, y + 12);
          ctx.stroke();
        } else {
          ctx.strokeStyle = style.muted;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        // Meta right side (subject / tag)
        const metaParts: string[] = [];
        if (q.subject) metaParts.push(q.subject);
        if (q.tag) metaParts.push(q.tag);
        const metaStr = metaParts.join(' · ');

        ctx.font = '500 17px "Plus Jakarta Sans", system-ui, sans-serif';
        const metaReserve = metaStr ? ctx.measureText(metaStr).width + 28 : 0;

        ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = q.completed ? style.subtle : style.ink;
        const lines = wrapLines(ctx, q.title, contentW - 48 - metaReserve, 1);
        const lineText = lines[0] || q.title;
        ctx.fillText(lineText, contentX + 44, y + 25);

        if (q.completed) {
          const textW = ctx.measureText(lineText).width;
          ctx.strokeStyle = style.subtle;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(contentX + 44, y + 18);
          ctx.lineTo(contentX + 44 + textW, y + 18);
          ctx.stroke();
        }

        if (metaStr) {
          ctx.textAlign = 'right';
          ctx.fillStyle = style.muted;
          ctx.font = '500 17px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.fillText(metaStr, contentX + contentW, y + 24);
          ctx.textAlign = 'left';
        }

        y += 58;
      }

      if (overflowCount > 0) {
        ctx.fillStyle = style.muted;
        ctx.font = '500 19px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText(`+ ${overflowCount} more quests in Studylog`, contentX + 44, y + 20);
      }
    }
  } else {
    // Study Time Export Card
    ctx.fillStyle = style.muted;
    ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Total recorded focus time', contentX, y + 10);

    y += 66;
    ctx.fillStyle = style.ink;
    ctx.font = '600 68px "IBM Plex Mono", monospace';
    ctx.fillText(formatDurationCompact(summary.totalSeconds), contentX, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = style.muted;
    ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      `${summary.sessions.length} ${summary.sessions.length === 1 ? 'session' : 'sessions'} · ${summary.questsCompleted}/${summary.questsTotal} quests`,
      contentX + contentW,
      y - 10,
    );
    ctx.textAlign = 'left';

    y += 54;

    const subjects = profile.subjects;
    const maxSec = Math.max(
      ...subjects.map((subj) => summary.subjectSeconds[subj] || 0),
      1,
    );

    for (const subj of subjects) {
      const sec = summary.subjectSeconds[subj] || 0;
      const ratio = sec / maxSec;
      const share = summary.totalSeconds > 0 ? Math.round((sec / summary.totalSeconds) * 100) : 0;

      ctx.fillStyle = style.ink;
      ctx.font = '600 26px "Fraunces", Georgia, serif';
      ctx.fillText(subj, contentX, y + 26);

      ctx.textAlign = 'right';
      ctx.fillStyle = style.ink;
      ctx.font = '600 24px "IBM Plex Mono", monospace';
      ctx.fillText(formatDurationCompact(sec), contentX + contentW - 76, y + 26);
      ctx.fillStyle = style.muted;
      ctx.font = '500 20px "IBM Plex Mono", monospace';
      ctx.fillText(`${share}%`, contentX + contentW, y + 26);
      ctx.textAlign = 'left';

      y += 44;
      roundRectPath(ctx, contentX, y, contentW, 20, 10);
      ctx.fillStyle = style.track;
      ctx.fill();

      if (sec > 0) {
        roundRectPath(ctx, contentX, y, Math.max(20, contentW * ratio), 20, 10);
        ctx.fillStyle = theme === 'starry' ? style.accent : SUBJECT_COLORS[subj];
        ctx.fill();
      }
      y += 66;
    }

    if (summary.totalSeconds === 0) {
      ctx.fillStyle = style.muted;
      ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('No study sessions logged on this date yet.', contentX, y + 12);
    }
  }

  // Footer stamp
  ctx.fillStyle = style.subtle;
  ctx.font = '500 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Studylog · Vortyx & Vyraxia', contentX, panelY + panelH - 34);

  ctx.textAlign = 'right';
  ctx.fillText('Midnight reset · 12:00 AM IST', contentX + contentW, panelY + panelH - 34);
  ctx.textAlign = 'left';

  ctx.restore();
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
