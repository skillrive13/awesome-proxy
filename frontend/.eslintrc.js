// Local ESLint overrides. CRA-bundled ESLint v8 doesn't ship
// `react-hooks/set-state-in-effect` (a newer experimental rule).
// We disable it because the rule false-positives on boolean
// useState setters called inside plain event handlers
// (e.g. an async onClick handler that sets a "busy" flag).
module.exports = {
  root: true,
  extends: ["react-app"],
  rules: {
    "react-hooks/set-state-in-effect": "off",
  },
};
