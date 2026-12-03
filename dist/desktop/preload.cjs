"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/desktop/preload.ts
var preload_exports = {};
module.exports = __toCommonJS(preload_exports);
var import_electron = require("electron");
var bridge = {
  isDesktop: true,
  platform: process.platform,
  pickFolder: () => import_electron.ipcRenderer.invoke("desktop:pick-folder"),
  showInExplorer: (targetPath) => import_electron.ipcRenderer.invoke("desktop:show-in-explorer", targetPath),
  openInEditor: (targetPath, editor) => import_electron.ipcRenderer.invoke("desktop:open-in-editor", targetPath, editor),
  openInTerminal: (targetPath, terminal) => import_electron.ipcRenderer.invoke("desktop:open-in-terminal", targetPath, terminal),
  getAppInfo: () => import_electron.ipcRenderer.invoke("desktop:app-info"),
  setAutoLaunch: (enabled) => import_electron.ipcRenderer.invoke("desktop:set-auto-launch", enabled)
};
import_electron.contextBridge.exposeInMainWorld("builderdevDesktop", bridge);
