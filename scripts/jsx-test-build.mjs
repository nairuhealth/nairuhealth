export const jsxTestBuildDefine = {
  "process.env.NODE_ENV": '"development"',
};

export function jsxTestProcessEnv(base = process.env) {
  return { ...base, NODE_ENV: "development" };
}
