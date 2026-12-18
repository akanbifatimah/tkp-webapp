import { setupWorker } from "msw/browser";
import { adminHandlers } from "./handlers/admin";
import { authHandlers } from "./handlers/auth";
import { configHandlers } from "./handlers/config";
import { connectHandlers } from "./handlers/connect";
import { lcmHandlers } from "./handlers/lcm";
import { planHandlers } from "./handlers/plans";
import { growHandlers } from "./handlers/grow";
import { prayerHandlers } from "./handlers/prayer";
import { projectHandlers } from "./handlers/projects";
import { eventHandlers, publicEventHandlers } from "./handlers/events";
import { duplicateHandlers } from "./handlers/duplicates";
import { importHandlers } from "./handlers/imports";
import { mgtTrackerHandlers } from "./handlers/mgt-tracker";
import { documentHandlers } from "./handlers/documents";
import { reportHandlers } from "./handlers/reports";
import { qrHandlers } from "./handlers/qr";
import { welcomeHandlers } from "./handlers/welcome";
import { hopHandlers, publicHopHandlers } from "./handlers/hop";
import { financeHandlers, mgtHandlers, peopleHandlers } from "./handlers/people";

export const handlers = [...authHandlers, ...connectHandlers, ...welcomeHandlers, ...lcmHandlers, ...planHandlers, ...adminHandlers, ...configHandlers, ...qrHandlers, ...duplicateHandlers, ...importHandlers, ...reportHandlers, ...growHandlers, ...prayerHandlers, ...projectHandlers, ...eventHandlers, ...publicEventHandlers, ...hopHandlers, ...publicHopHandlers, ...peopleHandlers, ...mgtHandlers, ...mgtTrackerHandlers, ...financeHandlers, ...documentHandlers];

export async function startMocks() {
  const worker = setupWorker(...handlers);
  await worker.start({ onUnhandledFrame: "bypass", quiet: true });
}
