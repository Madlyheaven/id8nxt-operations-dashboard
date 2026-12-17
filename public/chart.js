const COLORS = { ink: '#596277', grid: '#e9ebf4', base: '#5b49c9', focus: '#b95028' };
const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function series(ctx, values, color, mapPoint, bottom, fill = false) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.3;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  let segment = [];

  function drawSegment() {
    if (!segment.length) return;
    const [firstX, firstY] = segment[0];
    if (fill && segment.length > 1) {
      const gradient = ctx.createLinearGradient(0, 12, 0, bottom);
      gradient.addColorStop(0, '#8d79e83b');
      gradient.addColorStop(1, '#8d79e805');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(firstX, bottom);
      for (const [x, y] of segment) ctx.lineTo(x, y);
      ctx.lineTo(segment.at(-1)[0], bottom);
      ctx.closePath();
      ctx.fill();
    }

    ctx.beginPath();
    ctx.moveTo(firstX, firstY);
    for (const [x, y] of segment.slice(1)) ctx.lineTo(x, y);
    ctx.stroke();
    const [lastX, lastY] = segment.at(-1);
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3.4, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    segment = [];
  }

  values.forEach((value, index) => {
    if (value === null) drawSegment();
    else segment.push(mapPoint(value, index));
  });
  drawSegment();
}

export function drawErrorRate(canvas, daily) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 60 || height < 60 || !daily.length) return;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  const base = daily.map(row => row.errorRate);
  const focus = daily.map(row => row.highlightedRate);
  if (![...base, ...focus].some(Number.isFinite)) {
    ctx.fillStyle = COLORS.ink;
    ctx.font = '13px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('No request data in this window.', width / 2, height / 2);
    return;
  }

  const maximum = Math.max(0.2, ...base, ...focus);
  const step = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50].find(value => value * 4 >= maximum);
  const upper = 4 * step;
  const left = 46;
  const right = width - 17;
  const top = 13;
  const bottom = height - 31;
  const mapPoint = (value, index) => [
    left + (right - left) * (daily.length === 1 ? 0.5 : index / (daily.length - 1)),
    bottom - Math.max(0, value) / upper * (bottom - top),
  ];

  ctx.font = '11px "Segoe UI", system-ui';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.ink;
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (let index = 0; index <= 4; index++) {
    const value = index * step;
    const [, y] = mapPoint(value, 0);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillText(`${Number(value.toFixed(2))}%`, left - 7, y);
  }

  ctx.fillStyle = COLORS.ink;
  const marks = Math.min(daily.length, width < 420 ? 4 : 6);
  for (let i = 0; i < marks; i++) {
    const index = marks === 1 ? 0 : Math.round(i * (daily.length - 1) / (marks - 1));
    const [x] = mapPoint(0, index);
    ctx.textAlign = i === 0 ? 'left' : i === marks - 1 ? 'right' : 'center';
    ctx.fillText(dateLabel.format(new Date(daily[index].date)), x, bottom + 18);
  }

  series(ctx, base, COLORS.base, mapPoint, bottom, true);
  series(ctx, focus, COLORS.focus, mapPoint, bottom);
}
