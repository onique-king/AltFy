import { useEffect, useRef } from "react";

const turn = Math.PI * 2;
// Natural Earth 1:110m land, sampled at 2.4° latitude intervals from north to south.
// Each row spans 360° from the date line, with fewer samples near the poles.
const land = `...
.........
....#.#.........
.....#####......#.....
.......#####...#............
........#.#####...........#.......
........###...####.............##........
........##..##...####.....#...#.###########....
..#######.#...##...####......###.....################
#..#############..#.####........####.######################
...##############..#...##...#.....#.##.#########################
..###############....#...#...........#.###############################
....##...#########...####..............#############################....#...
...........#########...###.............#..##.###########################...##....
............###########.#####............##.....###########################.....##....
.............###########.######............##.###################################....#.....
..............##################...............########################################.........
................##############.#..#...............###########.############################...........
.................################.#..................####.####..###.#########################.............
.................################...................####..#.###....##..########################..##...........
..................################....................###....#.######.###..#######################...#............
...................################.....................###.....#.#########..#####################..#.................
....................###############........................######........############################...#####.............
......................#############.........................########.......##############################...#.................
........................###########..........................#########..####.###############################.....................
.........................######....#..........................#####################..##########################.....................
........................#.#####...............................##################.#####..########################.......................
............................####.....#.........................####################.#######.....#################..#......................
.............................###...#....#......................#####################.########....#######..#######...........................
..............................####.#.......#.....................#####################.#######......#####....######............................
................................#####.............................############################........###.....#####..............................
...................................####...........................#######################..###.........###......#####.....#.......................
......................................#....#.#......................########################..#..........##.........###.....#.......................
.......................................#.#.######....................##########################...........#........#.................................
...........................................########...................##########################............#.......#.................................
...........................................###########.................##.#..##################....................###.....##.........................
...........................................###########..........................###############.....................##....##...........................
.........................................###############.......................##############........................##..###.##...##...................
..........................................#################.....................############..........................##..##.##..#.#.##...#............
.........................................##################.....................###########...........................#.......#.....####..............
..........................................##################....................###########............................###...........####.............
..........................................##################....................##########...........................................#...............
..........................................################.....................###########....#.................................##..................
..........................................###############.....................############..#..............................#####...#..............
............................................############......................###########.###.............................######.###.............
............................................############.....................#########...##.............................##########.............
..........................................############.....................########....#...........................#############............
.........................................##########........................#######....#..........................###############..........
........................................#########........................#######...............................##############..........
........................................########........................#####...............................###############.........
.......................................#######.........................####...............................#############..........
......................................######.........................####..............................####...######..........
....................................######..................................................................####..........
...................................####.............................................................................#.
..................................##..............................................................................
................................###...........................................................................
...............................##.....................................................................#...
.............................###.....................................................................
............................##..................................................................
...........................##..............................................................
..........................##..........................................................
.................................................................................
............................................................................
......................................................................
....................#...........................................
......................................#.......###.###......
................#..............#.####.############...
..........#...##.....#########################.
....####.####.....#####################..
...######.....##################..
..######..#.###############.
..#####..###########..
#.##############
#########
###`.split("\n");

const rings = land.map((row, i) => {
  const latitude = turn * (.25 - (i + .5) / (2 * land.length));
  const radius = Math.cos(latitude);
  const dots = [];
  for (let j = 0; j < row.length; j++) {
    if (row[j] !== "#") continue;
    const longitude = ((j + .5) / row.length - .5) * turn;
    dots.push({
      x: radius * Math.sin(longitude),
      z: radius * Math.cos(longitude),
      beacon: (j * 17 + i * i * 31) % 41 === 0,
    });
  }
  return { y: -Math.sin(latitude), dots };
});

export default function SpaceGlobe3D({ motionBlur }: { motionBlur: number }) {
  const strength = useRef(motionBlur);
  useEffect(() => { strength.current = motionBlur; }, [motionBlur]);
  const ref = useRef<HTMLCanvasElement>(null);
  const rotation = useRef({ yaw: .3, pitch: .18, targetYaw: .3, targetPitch: .18 });

  useEffect(() => {
    const canvas = ref.current;
    const stage = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !stage) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const style = getComputedStyle(canvas);
    const view = rotation.current;
    let frame = 0, last = performance.now();
    let previous: MouseEvent | null = null;

    const draw = (now: number) => {
      const dt = Math.max(0, Math.min(50, now - last));
      const oldYaw = view.yaw, oldPitch = view.pitch;
      last = now;
      if (!motion.matches) {
        const spin = dt * .000085;
        const ease = 1 - Math.exp(-dt / 180);
        view.yaw += spin + (view.targetYaw - view.yaw) * ease;
        view.targetYaw += spin;
        view.pitch += (view.targetPitch - view.pitch) * ease;
        frame = requestAnimationFrame(draw);
      }
      const { yaw, pitch } = view;
      // Project each moving dot back along its own path over a short shutter interval.
      const exposure = motion.matches ? 0 : strength.current * .6 / Math.max(dt, 8);
      const dx = (yaw - oldYaw) * exposure, dy = (pitch - oldPitch) * exposure;
      const trail = Math.hypot(dx, dy);
      const factor = trail > .003 ? Math.min(1, .25 / trail) : 0;
      const prevSin = Math.sin(yaw - dx * factor), prevCos = Math.cos(yaw - dx * factor);
      const prevTilt = Math.sin(pitch - dy * factor), prevDepth = Math.cos(pitch - dy * factor);
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const tilt = Math.sin(pitch), depth = Math.cos(pitch);
      const radius = Math.min(canvas.width, canvas.height) * .466;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.setTransform(radius, 0, 0, radius, canvas.width / 2, canvas.height / 2);
      ctx.rotate(-.27);
      const light = !document.documentElement.classList.contains("dark");
      const landColor = light ? "#33353a" : "#a1a1aa";
      ctx.strokeStyle = light ? "#54575d" : "#888892";
      ctx.lineWidth = .006;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, turn);
      if (light) {
        const ocean = ctx.createRadialGradient(-.32, -.48, .04, 0, 0, 1);
        ocean.addColorStop(0, "#fafafa");
        ocean.addColorStop(.58, "#dedfe2");
        ocean.addColorStop(.94, "#a6a8ad");
        ocean.addColorStop(1, "#e4e5e7");
        ctx.fillStyle = ocean;
        ctx.fill();
      }
      ctx.globalAlpha = light ? .68 : .32;
      ctx.stroke();
      ctx.globalAlpha = light ? .26 : .12;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const longitude = yaw + i * turn / 12;
        const a = Math.sin(longitude), b = Math.cos(longitude) * tilt;
        for (let j = 0; j <= 72; j++) {
          const theta = j * turn / 72;
          const px = a * Math.cos(theta), py = depth * Math.sin(theta) + b * Math.cos(theta);
          if (j === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      }
      for (let i = -2; i <= 2; i++) {
        const latitude = i * turn / 12;
        const r = Math.cos(latitude), y = Math.sin(latitude) * depth;
        ctx.moveTo(r, y);
        ctx.ellipse(0, y, r, r * Math.abs(tilt), 0, 0, turn);
      }
      ctx.stroke();
      const accent = style.color;
      ctx.fillStyle = landColor;
      ctx.lineCap = "round";
      // Batch the trails in one stroke, keeping the globe outline and controls sharp.
      if (factor) {
        ctx.beginPath();
        for (const ring of rings) {
          for (const dot of ring.dots) {
            const z = dot.z * cos - dot.x * sin;
            if (z * depth <= ring.y * tilt) continue;
            const prevZ = dot.z * prevCos - dot.x * prevSin;
            ctx.moveTo(dot.x * prevCos + dot.z * prevSin, ring.y * prevDepth + prevZ * prevTilt);
            ctx.lineTo(dot.x * cos + dot.z * sin, ring.y * depth + z * tilt);
          }
        }
        ctx.strokeStyle = landColor;
        ctx.lineWidth = .015;
        ctx.globalAlpha = Math.min(.36, trail * 14);
        ctx.stroke();
      }
      for (const ring of rings) {
        for (const dot of ring.dots) {
          const z = dot.z * cos - dot.x * sin;
          const front = z * depth - ring.y * tilt;
          if (front <= 0) continue;
          const size = (dot.beacon ? .016 : light ? .012 : .0105) * (.55 + .55 * front);
          ctx.globalAlpha = Math.min(1, front * 6) * (dot.beacon ? 1 : .58 + .36 * front);
          if (dot.beacon) ctx.fillStyle = accent;
          const x = dot.x * cos + dot.z * sin, y = ring.y * depth + z * tilt;
          ctx.beginPath();
          ctx.arc(x, y, size, 0, turn);
          ctx.fill();
          if (dot.beacon) ctx.fillStyle = landColor;
        }
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    };

    const resize = () => {
      cancelAnimationFrame(frame);
      const scale = Math.min(devicePixelRatio, 2);
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      if (canvas.width && canvas.height) draw(performance.now());
    };
    const down = (event: MouseEvent) => {
      if (event.button !== 0 || motion.matches || (event.target as Element).closest("button")) return;
      previous = event;
      stage.classList.add("dragging");
    };
    const up = () => {
      previous = null;
      stage.classList.remove("dragging");
    };
    const move = (event: MouseEvent) => {
      if (!previous) return;
      if (!(event.buttons & 1) || motion.matches || !stage.clientWidth) return up();
      view.targetYaw += (event.clientX - previous.clientX) * 1.8 / stage.clientWidth;
      const dy = (event.clientY - previous.clientY) / stage.clientHeight;
      view.targetPitch = Math.max(-.65, Math.min(.65, view.targetPitch + dy));
      previous = event;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const theme = new MutationObserver(() => { if (motion.matches) resize(); });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-accent", "style"] });
    motion.addEventListener("change", resize);
    stage.addEventListener("mousedown", down);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    window.addEventListener("blur", up);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      theme.disconnect();
      motion.removeEventListener("change", resize);
      up();
      stage.removeEventListener("mousedown", down);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      window.removeEventListener("blur", up);
    };
  }, []);

  return <canvas className="space-globe" ref={ref} aria-hidden="true" />;
}
