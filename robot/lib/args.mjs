// 命令行参数：--key value、--flag、其余是位置参数。不为这点事引库。

export function parseArgs(argv, flags = []) {
  const opts = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (eq > 0) opts[key] = a.slice(eq + 1);
      else if (flags.includes(key)) opts[key] = true;
      else {
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("--")) throw new Error(`参数 --${key} 后面要跟一个值`);
        opts[key] = v;
        i++;
      }
    } else rest.push(a);
  }
  return { opts, rest };
}
