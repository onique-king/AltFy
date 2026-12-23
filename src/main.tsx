import React from "react";
import ReactDOM from "react-dom/client";
import Tray from "./Tray";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {location.hash === "#tray" ? <Tray /> : <App />}
  </React.StrictMode>,
);
