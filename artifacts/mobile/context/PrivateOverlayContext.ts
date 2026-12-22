import { createContext } from "react";

// Native modals and web portals can render above the workspace privacy shield.
// Only reveal a payment summary while its verified workspace is visible.
export const PrivateOverlayContext = createContext(false);
