import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { clearChunkReloadGuard } from "@/lib/lazy-retry";

// A successful boot means the newest index is loaded — release the one-shot
// reload guard so a future deploy can self-heal again.
clearChunkReloadGuard();

createRoot(document.getElementById("root")!).render(<App />);
