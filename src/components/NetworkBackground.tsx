import { useEffect, useRef } from "react";

export default function NetworkBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const style = getComputedStyle(canvas);
    const nodes = Array.from({ length: 200 }, () => ({
      dx: Math.random() - .5, dy: Math.random() - .5,
      phase: Math.random() * Math.PI * 2, speed: .18 + Math.random() * .19,
      x: 0, y: 0,
    }));
    let frame = 0, last = 0, width = 0, height = 0;

    const draw = (now: number) => {
      if (!motion.matches) frame = requestAnimationFrame(draw);
      if (last && now - last < 33) return;
      last = now;
      const spacing = Math.max(78, Math.sqrt(width * height / 160));
      const cols = Math.ceil(width / spacing);
      const rows = Math.ceil(height / spacing);
      const count = Math.min(nodes.length, cols * rows);
      const reach = spacing * 1.65;
      ctx.clearRect(0, 0, width, height);
      ctx.strokeStyle = "#3e6089";
      ctx.lineWidth = 1.25;
      for (let i = 0; i < count; i++) {
        const node = nodes[i];
        const angle = node.phase + now * .001 * node.speed;
        node.x = (i % cols + .5 + node.dx * .75) * width / cols + Math.cos(angle) * 32;
        node.y = (Math.floor(i / cols) + .5 + node.dy * .75) * height / rows + Math.sin(angle) * 29;
        for (let j = 0; j < i; j++) {
          const other = nodes[j];
          const distance = (node.x - other.x) ** 2 + (node.y - other.y) ** 2;
          if (distance >= reach * reach) continue;
          ctx.globalAlpha = .52 * (1 - distance / (reach * reach));
          ctx.beginPath();
          ctx.moveTo(node.x, node.y);
          ctx.lineTo(other.x, other.y);
          ctx.stroke();
        }
      }
      const accent = style.color;
      for (let i = 0; i < count; i++) {
        const { x, y } = nodes[i];
        const marked = i % 7 === 0;
        ctx.fillStyle = marked ? accent : "#506f95";
        if (marked) {
          ctx.globalAlpha = .12;
          ctx.beginPath();
          ctx.arc(x, y, 7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = marked ? .95 : .8;
        ctx.beginPath();
        ctx.arc(x, y, marked ? 3.5 : 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const resize = () => {
      cancelAnimationFrame(frame);
      const scale = Math.min(window.devicePixelRatio, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      last = 0;
      if (width && height) draw(performance.now());
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    motion.addEventListener("change", resize);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener("change", resize);
    };
  }, []);

  return <canvas ref={ref} />;
}
