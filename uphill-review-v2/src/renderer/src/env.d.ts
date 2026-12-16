import type { UphillApi } from "../../shared/types";

declare global {
  interface Window {
    uphill: UphillApi;
  }
}

declare module "*.css";

export {};
