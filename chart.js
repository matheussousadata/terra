const times = {
  short: new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }),
  day: new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })
};

export function moistureChart(canvas, tip, rows, end, hours, threshold) {
  const ordered = rows.toReversed();
  const start = end - hours * 3600000;
  let selected = -1;
  let points = [];

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpi = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * dpi;
    canvas.height = height * dpi;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpi, dpi);
    const left = 38, right = width - 13, top = 12, bottom = height - 28;
    const y = value => bottom - value / 100 * (bottom - top);
    const x = at => left + (at - start) / (end - start) * (right - left);
    ctx.font = '11px system-ui';
    ctx.fillStyle = '#56685c';
    ctx.textAlign = 'left';
    for (const tick of [0, 25, 50, 75, 100]) {
      ctx.strokeStyle = '#e2e9e1';
      ctx.beginPath();
      ctx.moveTo(left, y(tick));
      ctx.lineTo(right, y(tick));
      ctx.stroke();
      ctx.fillText(tick + '%', 0, y(tick) + 4);
    }
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#a57838';
    ctx.beginPath();
    ctx.moveTo(left, y(threshold));
    ctx.lineTo(right, y(threshold));
    ctx.stroke();
    ctx.setLineDash([]);
    const ticks = width > 430 ? 5 : 3;
    const format = hours === 168 ? times.day : times.short;
    for (let index = 0; index < ticks; index++) {
      const at = start + (end - start) * index / (ticks - 1);
      ctx.textAlign = index === 0 ? 'left' : index === ticks - 1 ? 'right' : 'center';
      ctx.fillText(format.format(at), x(at), height - 7);
    }
    points = ordered.map(row => [x(row.at), y(row.soil)]);
    if (!points.length) return;
    const trace = () => points.forEach(([px, py], index) => index ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
    const fill = ctx.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, '#62a87665');
    fill.addColorStop(1, '#62a87608');
    ctx.beginPath();
    trace();
    ctx.lineTo(points.at(-1)[0], bottom);
    ctx.lineTo(points[0][0], bottom);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.beginPath();
    trace();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#327950';
    ctx.lineJoin = 'round';
    ctx.stroke();
    const [px, py] = points[selected] || points.at(-1);
    if (selected >= 0) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#8aa691';
      ctx.beginPath();
      ctx.moveTo(px, top);
      ctx.lineTo(px, bottom);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, 2 * Math.PI);
    ctx.fillStyle = '#327950';
    ctx.fill();
    if (selected >= 0) {
      tip.textContent = times.day.format(ordered[selected].at) + ' · ' + times.short.format(ordered[selected].at) + ' · ' + ordered[selected].soil + '%';
      tip.hidden = false;
      tip.style.left = Math.max(0, Math.min(px + 8, width - tip.offsetWidth)) + 'px';
      tip.style.top = Math.max(0, py - 32) + 'px';
    }
  }
  canvas.onpointermove = event => {
    if (!points.length) return;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    selected = points.reduce((closest, point, index) =>
      Math.abs(point[0] - x) < Math.abs(points[closest][0] - x) ? index : closest, 0);
    draw();
  };
  canvas.onpointerleave = () => {
    selected = -1;
    tip.hidden = true;
    draw();
  };
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  draw();
  return () => observer.disconnect();
}
