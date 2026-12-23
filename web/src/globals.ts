// cy ships as a global script bundle that reads React from window. This module must be
// imported before cy-design-system's bundle.js so the bundle finds it.
import * as React from "react";
import * as ReactDOM from "react-dom";

declare global {
  interface Window {
    React: typeof React;
    ReactDOM: typeof ReactDOM;
    Cy: unknown;
  }
}

window.React = React;
window.ReactDOM = ReactDOM;
