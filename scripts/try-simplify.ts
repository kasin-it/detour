import { simplify } from "../agent/lib/geo";
const loop: [number, number][] = Array.from({ length: 2000 }, (_, i) => [11 + Math.sin((i / 2000) * Math.PI * 2), 48 + Math.cos((i / 2000) * Math.PI * 2) - 1]);
loop.push(loop[0]!);
console.log(simplify(loop, 600).length);
