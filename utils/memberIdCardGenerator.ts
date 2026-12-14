export interface MemberIdCardData {
  fullName: string;
  role: string;
  membershipNumber: string;
  status?: string;
  photoUrl?: string | null;
  joinedDate?: string | null;
  approvedDate?: string | null;
  dateOfBirth?: string | null;
  qualification?: string | null;
  phone?: string | null;
}

export const PHDY_LOGO_URL =
  'https://res.cloudinary.com/dbohmpxko/image/upload/v1729417549/LogoWithoutBG_qzoqus.png';

export function formatCardDate(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';

  // Handle DD/MM/YYYY format if present
  const ddmmyyyy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (ddmmyyyy) {
    const [, dd, mm, yyyy] = ddmmyyyy;
    const parsed = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatMemberRole(rawRole?: string | null, isAdmin?: boolean): string {
  if (isAdmin) return 'Administrator';
  const clean = String(rawRole || '').trim();
  const lower = clean.toLowerCase();

  if (!lower || lower === 'user' || lower === 'member' || lower === 'active member') {
    return 'PHDY Member';
  }
  if (lower === 'admin' || lower === 'administrator') return 'Administrator';
  if (lower === 'treasurer') return 'Treasurer';
  if (lower === 'phdy_member' || lower === 'phdy member' || lower === 'official phdy member') {
    return 'PHDY Member';
  }
  if (lower === 'founding member') return 'Founding Member';

  return clean
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

async function loadImageForCanvas(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;

  // Attempt 1: Direct Image load with CORS enabled
  const direct = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  if (direct) return direct;

  // Attempt 2: Fetch as Blob (helps with cached images missing CORS headers)
  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      const cacheBuster = url.includes('?') ? `&_cb=${Date.now()}` : `?_cb=${Date.now()}`;
      const res = await fetch(`${url}${cacheBuster}`, { mode: 'cors' });
      if (!res.ok) return null;
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.onload = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(el);
        };
        el.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
        };
        el.src = objectUrl;
      });
      return img;
    } catch {
      return null;
    }
  }

  return null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function drawContainImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const scale = Math.min(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
) {
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  ctx.fillText(`${clipped}…`, x, y);
}

/**
 * Generates a high-resolution PNG of ONLY the PHDY Digital Member ID Card
 * using pure HTML5 Canvas 2D (immune to Tailwind v4 oklch parsing errors and never invokes window.print).
 */
export async function downloadMemberIdCardPng(data: MemberIdCardData): Promise<void> {
  const width = 1200;
  const height = 760;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas for ID card export.');
  }

  // Load images in parallel (fail-safe)
  const [logoImg, photoImg] = await Promise.all([
    loadImageForCanvas(PHDY_LOGO_URL),
    data.photoUrl ? loadImageForCanvas(data.photoUrl) : Promise.resolve(null),
  ]);

  // 1. Card Outer Clip & Rich Gradient Background
  ctx.save();
  drawRoundedRect(ctx, 0, 0, width, height, 42);
  ctx.clip();

  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#0f172a');
  bgGrad.addColorStop(0.55, '#1e293b');
  bgGrad.addColorStop(1, '#431407');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient orange glow bottom-right
  const glowGrad = ctx.createRadialGradient(width - 120, height - 80, 20, width - 120, height - 80, 420);
  glowGrad.addColorStop(0, 'rgba(249, 115, 22, 0.22)');
  glowGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, width, height);

  // Decorative watermark rings bottom-right
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.08)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(width - 90, height - 70, 175, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(width - 90, height - 70, 125, 0, Math.PI * 2);
  ctx.stroke();

  // Top orange accent stripe
  const topBarGrad = ctx.createLinearGradient(0, 0, width, 0);
  topBarGrad.addColorStop(0, '#f97316');
  topBarGrad.addColorStop(0.5, '#fb923c');
  topBarGrad.addColorStop(1, '#ea580c');
  ctx.fillStyle = topBarGrad;
  ctx.fillRect(0, 0, width, 10);

  // 2. Header Section
  const padX = 56;
  const headerTop = 44;

  // Logo container
  drawRoundedRect(ctx, padX, headerTop, 84, 84, 22);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  if (logoImg) {
    drawContainImage(ctx, logoImg, padX + 8, headerTop + 8, 68, 68);
  } else {
    ctx.fillStyle = '#ea580c';
    ctx.font = '900 24px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PHDY', padX + 42, headerTop + 42);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // Org Title & Subtitle
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 32px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  drawTruncatedText(ctx, 'Pedda Harivanam Development Youth', padX + 106, headerTop + 38, 720);

  ctx.fillStyle = '#fb923c';
  ctx.font = '700 17px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('OFFICIAL DIGITAL MEMBER CARD', padX + 106, headerTop + 70);

  // Status Pill (Active)
  const statusLabel = (data.status || 'ACTIVE').toUpperCase();
  ctx.font = '800 15px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const pillTextWidth = ctx.measureText(statusLabel).width;
  const pillW = Math.max(108, pillTextWidth + 46);
  const pillH = 38;
  const pillX = width - padX - pillW;
  const pillY = headerTop + 22;

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 19);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Green dot inside pill
  ctx.beginPath();
  ctx.arc(pillX + 20, pillY + pillH / 2, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#34d399';
  ctx.fill();

  ctx.fillStyle = '#6ee7b7';
  ctx.textBaseline = 'middle';
  ctx.fillText(statusLabel, pillX + 34, pillY + pillH / 2 + 1);
  ctx.textBaseline = 'alphabetic';

  // Header Divider
  const dividerY = 160;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, dividerY);
  ctx.lineTo(width - padX, dividerY);
  ctx.stroke();

  // 3. Main Content Section
  const bodyTop = 194;
  const photoW = 228;
  const photoH = 264;

  // Photo Frame
  ctx.save();
  drawRoundedRect(ctx, padX, bodyTop, photoW, photoH, 26);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  ctx.clip();

  if (photoImg) {
    drawCoverImage(ctx, photoImg, padX, bodyTop, photoW, photoH);
  } else {
    // Stylized initials fallback
    const initials = (data.fullName || 'P')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('');
    ctx.fillStyle = '#334155';
    ctx.fillRect(padX, bodyTop, photoW, photoH);
    ctx.fillStyle = '#fb923c';
    ctx.font = '900 76px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials || 'PM', padX + photoW / 2, bodyTop + photoH / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  // Photo border
  drawRoundedRect(ctx, padX, bodyTop, photoW, photoH, 26);
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.65)';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Membership Number box right below photo
  const idBoxY = bodyTop + photoH + 22;
  drawRoundedRect(ctx, padX, idBoxY, photoW, 74, 18);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fb923c';
  ctx.font = '700 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('MEMBERSHIP NO.', padX + photoW / 2, idBoxY + 26);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  drawTruncatedText(
    ctx,
    data.membershipNumber || 'PHDY-MEMBER',
    padX + photoW / 2,
    idBoxY + 56,
    photoW - 20
  );
  ctx.textAlign = 'left';

  // Right Column: Name, Role Badge, and Metadata Grid
  const rightX = padX + photoW + 46;
  const rightWidth = width - padX - rightX;

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 15px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('MEMBER FULL NAME', rightX, bodyTop + 20);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  drawTruncatedText(ctx, data.fullName || 'PHDY Member', rightX, bodyTop + 68, rightWidth);

  // Role Badge
  const formattedRole = formatMemberRole(data.role);
  ctx.font = '800 17px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const roleLabel = `ROLE: ${formattedRole.toUpperCase()}`;
  const roleBadgeW = Math.min(rightWidth, ctx.measureText(roleLabel).width + 40);
  const roleBadgeY = bodyTop + 88;

  drawRoundedRect(ctx, rightX, roleBadgeY, roleBadgeW, 40, 12);
  ctx.fillStyle = 'rgba(249, 115, 22, 0.22)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = '#fed7aa';
  ctx.textBaseline = 'middle';
  drawTruncatedText(ctx, roleLabel, rightX + 20, roleBadgeY + 21, roleBadgeW - 36);
  ctx.textBaseline = 'alphabetic';

  // Inner Divider
  const subDividerY = bodyTop + 150;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(rightX, subDividerY);
  ctx.lineTo(width - padX, subDividerY);
  ctx.stroke();

  // Details Grid (2 columns × up to 3 rows)
  const fields: { label: string; value: string; accent?: boolean }[] = [
    { label: 'MEMBER ROLE', value: formattedRole, accent: true },
    {
      label: 'JOINED DATE',
      value: formatCardDate(data.joinedDate) || 'Active Member',
    },
    {
      label: 'APPROVED DATE',
      value: formatCardDate(data.approvedDate) || formatCardDate(data.joinedDate) || 'Verified',
    },
    ...(data.dateOfBirth
      ? [{ label: 'DATE OF BIRTH', value: formatCardDate(data.dateOfBirth) }]
      : []),
    ...(data.qualification
      ? [{ label: 'QUALIFICATION', value: String(data.qualification) }]
      : []),
    ...(data.phone ? [{ label: 'PHONE', value: String(data.phone) }] : []),
  ];

  const colGap = 28;
  const colW = (rightWidth - colGap) / 2;
  const rowStartY = subDividerY + 40;
  const rowHeight = 76;

  fields.slice(0, 6).forEach((field, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = rightX + col * (colW + colGap);
    const fy = rowStartY + row * rowHeight;

    ctx.fillStyle = field.accent ? '#fb923c' : '#94a3b8';
    ctx.font = '700 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(field.label, fx, fy);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    drawTruncatedText(ctx, field.value, fx, fy + 30, colW - 8);
  });

  // 4. Footer Section
  const footerDividerY = height - 92;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, footerDividerY);
  ctx.lineTo(width - padX, footerDividerY);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Pedda Harivanam Village, Adoni Mandal, Kurnool Dist.', padX, height - 42);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#fb923c';
  ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('phdy.org', width - padX, height - 42);
  ctx.textAlign = 'left';

  // Crisp inner border around the rounded card
  ctx.restore();
  drawRoundedRect(ctx, 1.5, 1.5, width - 3, height - 3, 40.5);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // 5. Export strictly as PNG image download
  const safeName = (data.membershipNumber || data.fullName || 'Member')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const filename = `PHDY_ID_Card_${safeName || 'Member'}.png`;

  await new Promise<void>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        try {
          const dataUrl = canvas.toDataURL('image/png');
          const link = document.createElement('a');
          link.href = dataUrl;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          resolve();
        } catch (err) {
          reject(err);
        }
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      resolve();
    }, 'image/png');
  });
}
