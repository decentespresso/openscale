(() => {
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const layout = { left: 38, right: 20, top: 17, bottom: 107, height: 132 };

  function makeChart(id, field, minimumMax) {
    const svg = document.getElementById(id);
    const scales = svg.querySelector('.chart-scales');
    const labels = Array.from({ length: 7 }, () => document.createElementNS(svgNamespace, 'text'));
    scales.replaceChildren(...labels);
    return {
      svg, field, minimumMax, labels,
      grid: svg.querySelector('.chart-grid'),
      trace: svg.querySelector('.chart-trace'),
      marker: svg.querySelector('.chart-marker'),
      markerLine: svg.querySelector('.chart-marker line'),
      markerLabel: svg.querySelector('.chart-marker text'),
    };
  }

  const charts = [
    makeChart('weight-chart', 'weight_g', 30),
    makeChart('flow-chart', 'flow_g_s', 3),
  ];
  let pending = false;
  let currentShot = null;

  function niceStep(value) {
    const base = 10 ** Math.floor(Math.log10(value));
    return base * ([1, 2, 5, 10].find(step => step >= value / base) ?? 10);
  }

  function line(x1, y1, x2, y2) {
    return `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }

  function label(node, x, y, text, anchor) {
    node.setAttribute('x', x);
    node.setAttribute('y', y);
    node.setAttribute('text-anchor', anchor);
    node.textContent = text;
  }

  function tracePath(samples, field, xAt, yAt) {
    let path = '';
    let previous = null;
    for (const sample of samples) {
      const value = sample[field];
      if (!Number.isFinite(sample.timer_elapsed_ms) || !Number.isFinite(value)) {
        previous = null;
        continue;
      }
      const x = xAt(sample.timer_elapsed_ms).toFixed(1);
      const y = yAt(value).toFixed(1);
      const start = !previous || sample.segment !== previous.segment;
      path += start ? `M${x} ${y}h0` : `L${x} ${y}`;
      previous = sample;
    }
    return path;
  }

  function drawChart(chart, samples, firstDrop, timeStep, intervals) {
    const width = chart.svg.clientWidth || 400;
    const { left, top, bottom, height } = layout;
    const right = width - layout.right;
    chart.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    let minimum = 0;
    let maximum = chart.minimumMax;
    for (const sample of samples) {
      const value = sample[chart.field];
      if (!Number.isFinite(value)) continue;
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
    }
    const min = minimum < 0 ? -niceStep(-minimum) : 0;
    const max = niceStep(maximum);
    const xAt = value => left + (right - left) * value / (timeStep * intervals);
    const yAt = value => bottom - (bottom - top) * (value - min) / (max - min);
    let grid = '';
    [max, (min + max) / 2, min].forEach((tick, i) => {
      const y = yAt(tick);
      grid += line(left, y, right, y);
      label(chart.labels[i], left - 5, y + 4, String(Number(tick.toFixed(1))), 'end');
    });
    chart.labels.slice(3).forEach((node, i) => {
      if (i > intervals) {
        node.textContent = '';
        return;
      }
      const tick = i * timeStep;
      const x = xAt(tick);
      grid += line(x, top, x, bottom);
      label(node, x, height - 8, `${tick / 1000} s`, i === intervals ? 'end' : 'middle');
    });
    chart.grid.setAttribute('d', grid);
    chart.trace.setAttribute('d', tracePath(samples, chart.field, xAt, yAt));
    chart.marker.setAttribute('visibility', firstDrop === null ? 'hidden' : 'visible');
    if (firstDrop === null) return;
    const x = xAt(firstDrop);
    chart.markerLine.setAttribute('x1', x);
    chart.markerLine.setAttribute('x2', x);
    chart.markerLine.setAttribute('y1', top);
    chart.markerLine.setAttribute('y2', bottom);
    const alignRight = x <= right - 62;
    label(chart.markerLabel, x + (alignRight ? 4 : -4), top - 5, 'First drop', alignRight ? 'start' : 'end');
  }

  function scheduleRender() {
    if (pending) return;
    pending = true;
    window.requestAnimationFrame(() => {
      pending = false;
      const timerStart = currentShot?.timer_start_ms;
      const dropOffset = currentShot?.first_drop_ms;
      const samples = Number.isFinite(timerStart) ? currentShot.samples : [];
      const firstDrop = Number.isFinite(timerStart) && Number.isFinite(dropOffset) && dropOffset >= timerStart
        ? dropOffset - timerStart : null;
      const duration = Math.max(30000, samples.at(-1)?.timer_elapsed_ms ?? 0, firstDrop ?? 0);
      const timeStep = niceStep(duration / 3);
      const intervals = Math.min(3, Math.ceil(duration / timeStep));
      charts.forEach(chart => drawChart(chart, samples, firstDrop, timeStep, intervals));
    });
  }

  window.renderDrsCharts = shot => {
    currentShot = shot;
    scheduleRender();
  };

  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(scheduleRender);
    charts.forEach(chart => observer.observe(chart.svg));
  } else {
    window.addEventListener('resize', scheduleRender);
  }
  scheduleRender();
})();
