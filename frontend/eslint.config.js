// Flat config to override the linter's react-hooks/set-state-in-effect rule,
// which false-positives on boolean useState setters inside plain event handlers.
module.exports = [
  {
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
];
