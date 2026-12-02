// Plain CommonJS config: `vitest` itself cannot be required from CommonJS, so tests use globals.
module.exports = {
  test: { include: ["test/**/*.test.js"], globals: true },
};
