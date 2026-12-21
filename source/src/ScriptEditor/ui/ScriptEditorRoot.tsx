import type { ContentFilePath } from "../../Paths/ContentFile";

import React, { useEffect, useMemo, useRef } from "react";
import * as monaco from "monaco-editor";

import type * as acorn from "acorn";
import * as walk from "acorn-walk";
import { extendAcornWalkForTypeScriptNodes } from "../../ThirdParty/acorn-typescript-walk";
import { extend as extendAcornWalkForJsxNodes } from "acorn-jsx-walk";

import { Editor } from "./Editor";

import { Page, Router } from "../../ui/Router";
import { dialogBoxCreate } from "../../ui/React/DialogBox";
import { SnackbarEvents } from "../../ui/React/Snackbar";
import { ToastVariant } from "@enums";
import { checkInfiniteLoop } from "../../Script/RamCalculations";

import { Settings } from "../../Settings/Settings";
import { iTutorialNextStep, ITutorial, iTutorialSteps } from "../../InteractiveTutorial";
import { debounce } from "lodash";
import { GetServer } from "../../Server/AllServers";

import { PromptEvent } from "../../ui/React/PromptManager";

import { useRerender } from "../../ui/React/hooks";

import { isUnsavedFile, getServerCode, makeModel, saveScript } from "./utils";
import { OpenScript } from "./OpenScript";
import { Tabs } from "./Tabs";
import { Toolbar } from "./Toolbar";
import { NoOpenScripts } from "./NoOpenScripts";
import { ScriptEditorContextProvider, useScriptEditorContext } from "./ScriptEditorContext";
import { useVimEditor } from "./useVimEditor";
import { useCallback } from "react";
import { type AST, getFileType, getModuleScript, parseAST } from "../../utils/ScriptTransformer";
import { RamCalculationErrorCode } from "../../Script/RamCalculationErrorCodes";
import { hasScriptExtension, isLegacyScript, type ScriptFilePath } from "../../Paths/ScriptFilePath";
import { hasBuiExtension } from "../../Paths/BuiFilePath";
import type { BaseServer } from "../../Server/BaseServer";
import {
  convertKeyboardEventToKeyCombination,
  CurrentKeyBindings,
  determineKeyBindingTypes,
  ScriptEditorAction,
} from "../../utils/KeyBindingUtils";
import { createRunningScriptInstance, startWorkerScript } from "../../NetscriptWorker";
import type { PositiveInteger } from "../../types";
import { EditorEvents, openScripts } from "../EditorData";
import { IS_CLIENT } from "../../mirror/bypass";
import { rpcCommand } from "../../mirror/client";
import { tryAction } from "../../mirror/actions";
import type { FileChangeAction } from "../../mirror/types";
import { GameCycleEvents } from "../../GameCycleEvents";

// Extend acorn-walk to support TypeScript nodes.
extendAcornWalkForTypeScriptNodes(walk.base);

// Extend acorn-walk to support JSX nodes.
extendAcornWalkForJsxNodes(walk.base);

type IStandaloneCodeEditor = monaco.editor.IStandaloneCodeEditor;

interface IProps {
  // Map of filename -> code
  files: Map<ContentFilePath, string>;
  hostname: string;
  vim: boolean;
}

let currentScript: OpenScript | null = null;

function Root(props: IProps): React.ReactElement {
  const rerender = useRerender();
  const editorRef = useRef<IStandaloneCodeEditor | null>(null);

  // This is the workaround for a bug in monaco-editor: https://github.com/microsoft/monaco-editor/issues/4455
  const removeOutlineOfEditor = useCallback(() => {
    if (!editorRef.current) {
      return;
    }
    const containerDomNode = editorRef.current.getContainerDomNode();
    const elements = containerDomNode.getElementsByClassName("monaco-editor");
    if (elements.length === 0) {
      return;
    }
    const editorElement = elements[0];
    (editorElement as HTMLElement).style.outline = "none";
  }, [editorRef]);

  /**
   * The TypeScript compiler needs time to perform type-checking, so in some edge cases, the editor shows the 2792 error
   * ("Cannot find module") even after we created the required models. For example, let's say "ts.ts" script imports
   * "sum" function from "sum.js". The flow is like this:
   * - The player opens "ts.ts". The editor opens with a model for "ts.ts".
   * - TSC starts performing type-checking. This action is asynchronous.
   * - makeModelsForImports is called to dynamically create models for imported modules. We create a model for "sum.js".
   * After this model is created, it's synced to both language workers (check "onDidCreateModel" code in
   * src\ScriptEditor\ScriptEditor.ts).
   * - Before the model of "sum.js" is synced properly, TSC finishes typechecking. At this point, it cannot find
   * relevant data of "sum.js", so it thinks that "sum.js" is not loaded.
   * - The editor shows an error marker at the import code of "sum.js".
   *
   * The error markers will disappear when the player edits the code (the model is updated when the code is changed), so
   * this is not a big problem. Nonetheless, we will still work around this problem to minimize the chance of showing
   * wrong error markers. In order to do that, we check error markers after a short delay (2 seconds); if there is a
   * false-positive error marker, we will reload the model. Reloading the model will force the type-checking to run
   * again.
   */
  const reloadModelOfCurrentScript = useMemo(
    () =>
      debounce(() => {
        if (!currentScript || !editorRef.current) {
          return;
        }
        const markers = monaco.editor.getModelMarkers({
          resource: currentScript.model.uri,
        });
        let needToReloadModel = false;
        for (const marker of markers) {
          // 2792: "Cannot find module" error
          if (marker.code !== "2792") {
            continue;
          }
          needToReloadModel = true;
          break;
        }
        if (needToReloadModel) {
          const currentModel = editorRef.current.getModel();
          // Save the current cursor position. The position resets when the model is changed.
          const currentPosition = editorRef.current.getPosition();
          // Reload the model.
          currentModel?.setValue(currentModel.getValue());
          // Restore the saved position.
          if (currentPosition) {
            editorRef.current.setPosition(currentPosition);
          }
        }
      }, 2000),
    [],
  );

  const makeModelsForImports = useCallback(
    function (ast: AST, server: BaseServer): void {
      if (!currentScript) {
        return;
      }
      // Skipping processing if the current file is not a script or it's a legacy script.
      if (!hasScriptExtension(currentScript.path) || isLegacyScript(currentScript.path)) {
        return;
      }
      // Dynamically load imported scripts.
      walk.simple(
        ast as acorn.Node, // Pretend that ast is an acorn node
        {
          ImportDeclaration: (node: acorn.ImportDeclaration) => {
            if (typeof node.source.value !== "string" || !currentScript) {
              return;
            }
            const importedScript = getModuleScript(
              node.source.value,
              currentScript.path as ScriptFilePath,
              server.scripts,
            );
            /**
             * We use openScripts to store all opened files when the player opens them in the editor. When they edit code,
             * the changed code is in openScripts, regardless of whether they save it. When the player switches from the
             * editor tab to another tab, all models are disposed, so the next time they open the editor, this function
             * will load imported scripts. However, if the player did not save their code, loaded scripts would not
             * contain changed code. Therefore, for each loaded script, we need to check if it is in openScripts. If it
             * is, we use the script content in openScripts.
             */
            let code = importedScript.code;
            for (const openScript of openScripts) {
              if (openScript.hostname !== importedScript.server || openScript.path !== importedScript.filename) {
                continue;
              }
              code = openScript.code;
            }
            makeModel(importedScript.server, importedScript.filename, code);
          },
        },
      );
      // Reload the model to force the type-checking to run again.
      reloadModelOfCurrentScript();
    },
    [reloadModelOfCurrentScript],
  );

  const { options, showRAMError, updateRAM, startUpdatingRAM, finishUpdatingRAM } = useScriptEditorContext();

  const decorations = useRef<monaco.editor.IEditorDecorationsCollection | undefined>();

  const beautify = useCallback(async (): Promise<void> => {
    const action = editorRef.current?.getAction("editor.action.formatDocument");
    if (action == null) {
      return;
    }
    return action.run().catch((error) => console.error(error));
  }, []);

  const save = useCallback(async (): Promise<boolean> => {
    if (currentScript === null) {
      console.error("currentScript is null when it shouldn't be. Unable to save script");
      return false;
    }

    const preSave = options.beautifyOnSave ? beautify : () => Promise.resolve();

    // this is duplicate code with saving later.
    if (ITutorial.isRunning && ITutorial.currStep === iTutorialSteps.ScriptEditorEditAndSave) {
      //Make sure filename + code properly follow tutorial
      if (currentScript.path !== "n00dles.js") {
        dialogBoxCreate("暂时不要更改脚本名称。");
        return false;
      }
      const cleanCode = currentScript.code.replace(/\s/g, "");
      const expectedCleanCode = `/**@param{NS}ns*/exportasyncfunctionmain(ns){while(true){awaitns.hack("n00dles");}}`;
      if (!cleanCode.includes(expectedCleanCode)) {
        dialogBoxCreate("请从教程中复制并粘贴代码！");
        return false;
      }

      //Save the script
      await preSave();
      const saved = saveScript(currentScript);
      if (!saved) {
        return false;
      }
      Router.toPage(Page.Terminal);

      if (IS_CLIENT) {
        tryAction("game.iTutorialNextStep");
      } else {
        iTutorialNextStep();
      }

      return true;
    }
    await preSave();
    const saved = saveScript(currentScript);
    rerender();
    return saved;
  }, [rerender, options.beautifyOnSave, beautify]);

  const run = useCallback(async () => {
    if (currentScript === null) {
      return;
    }
    // Check if "currentScript" is a script or a browser UI script. It may be a text file.
    const isBui = hasBuiExtension(currentScript.path);
    if (!hasScriptExtension(currentScript.path) && !isBui) {
      dialogBoxCreate(`无法运行 ${currentScript.path}，它不是脚本。`);
      return;
    }
    // Check if the current script's server is valid.
    const server = GetServer(currentScript.hostname);
    if (server === null) {
      return;
    }

    // Always save before doing anything else. If saving fails, never start the
    // script with stale server content (or no content at all).
    const saved = await save();
    if (!saved) {
      return;
    }
    if (currentScript === null) {
      return;
    }

    if (IS_CLIENT) {
      if (isBui) {
        const result = rpcCommand("bui.open", {
          hostname: currentScript.hostname,
          filename: currentScript.path,
          args: [],
        });
        if (!result.ok) {
          dialogBoxCreate(result.error ?? `无法打开 UI 脚本 ${currentScript.path}`);
        }
        return;
      }
      /**
       * Mirror client: RAM validation + startup happen on the server
       * (`script.run` command mirrors the original createRunningScriptInstance /
       * startWorkerScript semantics). The rpc response carries the updated
       * snapshot, so the new process shows up right away; errors keep the
       * original dialog semantics.
       */
      const result = rpcCommand("script.run", {
        hostname: currentScript.hostname,
        filename: currentScript.path,
        args: [],
        threads: 1,
        temporary: false,
        preventDuplicates: false,
      });
      if (!result.ok) {
        dialogBoxCreate(result.error ?? `无法运行 ${currentScript.path}`);
      }
      return;
    }

    if (isBui || !hasScriptExtension(currentScript.path)) {
      dialogBoxCreate("浏览器 UI 脚本只能在浏览器页面中打开。");
      return;
    }

    const result = createRunningScriptInstance(
      server,
      currentScript.path,
      { threads: 1 as PositiveInteger, temporary: false, preventDuplicates: false },
      [],
    );
    if (!result.success) {
      dialogBoxCreate(result.message);
      return;
    }
    startWorkerScript(result.runningScript, server);
  }, [save]);

  useEffect(() => {
    async function keydown(event: KeyboardEvent) {
      if (Settings.DisableHotkeys) {
        return;
      }
      const keyBindingTypes = determineKeyBindingTypes(CurrentKeyBindings, convertKeyboardEventToKeyCombination(event));
      if (keyBindingTypes.has(ScriptEditorAction.Save)) {
        event.preventDefault();
        event.stopPropagation();
        await save();
      }
      if (keyBindingTypes.has(ScriptEditorAction.GoToTerminal)) {
        event.preventDefault();
        Router.toPage(Page.Terminal);
      }
      if (keyBindingTypes.has(ScriptEditorAction.Run)) {
        event.preventDefault();
        await run();
      }
    }
    const listener = (event: KeyboardEvent) => {
      keydown(event).catch((error) => console.error(error));
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [save, run]);

  const infLoop = useCallback(
    function (ast: AST, code: string): void {
      if (editorRef.current === null || currentScript === null || isLegacyScript(currentScript.path)) {
        return;
      }
      if (!decorations.current) {
        decorations.current = editorRef.current.createDecorationsCollection();
      }
      const possibleLines = checkInfiniteLoop(ast, code);
      if (possibleLines.length !== 0) {
        decorations.current.set(
          possibleLines.map((awaitWarning) => ({
            range: {
              startLineNumber: awaitWarning,
              startColumn: 1,
              endLineNumber: awaitWarning,
              endColumn: 10,
            },
            options: {
              isWholeLine: true,
              glyphMarginClassName: "myGlyphMarginClass",
              glyphMarginHoverMessage: {
                value:
                  "可能存在无限循环，请 await 某个操作。如果这是误报，请使用 `// @ignore-infinite` 来忽略此警告。",
              },
            },
          })),
        );
      } else {
        decorations.current.clear();
      }
    },
    [editorRef],
  );

  const debouncedCodeParsing = useMemo(
    () =>
      debounce((newCode: string) => {
        let server;
        if (!currentScript || !hasScriptExtension(currentScript.path)) {
          showRAMError();
          return;
        }
        if (!(server = GetServer(currentScript.hostname))) {
          showRAMError({
            errorCode: RamCalculationErrorCode.InvalidServer,
            errorMessage: `服务器 ${currentScript.hostname} 不存在`,
          });
          return;
        }
        let ast;
        try {
          ast = parseAST(currentScript.path, currentScript.hostname, newCode, getFileType(currentScript.path));
          makeModelsForImports(ast, server);
        } catch (error) {
          showRAMError({
            errorCode: RamCalculationErrorCode.SyntaxError,
            errorMessage: error instanceof Error ? error.message : String(error),
          });
          return;
        }
        infLoop(ast, newCode);
        updateRAM(ast, currentScript.path, server);
        finishUpdatingRAM();
      }, 300),
    [finishUpdatingRAM, infLoop, makeModelsForImports, showRAMError, updateRAM],
  );

  const parseCode = useCallback(
    (newCode: string) => {
      startUpdatingRAM();
      debouncedCodeParsing(newCode);
    },
    [startUpdatingRAM, debouncedCodeParsing],
  );

  /** Close a tab at index (without prompting) and switch to a remaining tab. */
  function closeScriptTab(index: number): void {
    const closingScript = openScripts[index];
    if (!closingScript) return;
    const wasCurrentScript = closingScript === currentScript;
    // unmounting the editor will dispose all, doesnt hurt to dispose on close aswell
    closingScript.model?.dispose();
    openScripts.splice(index, 1);
    if (openScripts.length === 0) {
      currentScript = null;
      Router.toPage(Page.Terminal);
      rerender();
      return;
    }
    // Change current script if we closed it
    if (wasCurrentScript) {
      // Keep the same index unless we were on the last script
      const indexOffset = openScripts.length === index ? -1 : 0;
      currentScript = openScripts[index + indexOffset];
      if (editorRef.current !== null) {
        if (!currentScript.model || currentScript.model.isDisposed()) {
          currentScript.regenerateModel();
        }
        editorRef.current.setModel(currentScript.model);
        editorRef.current.setPosition(currentScript.lastPosition);
        editorRef.current.revealLineInCenter(currentScript.lastPosition.lineNumber);
        parseCode(currentScript.code);
        editorRef.current.focus();
      }
    }
    rerender();
    removeOutlineOfEditor();
  }

  /**
   * Apply the latest server state to one open editor tab.
   * Returns true when tab state changed and a rerender is needed.
   */
  function applyServerStateToOpenScript(
    openScript: OpenScript,
    index: number,
    latestServerCode: string | null,
  ): boolean {
    const label = `${openScript.hostname}:/${openScript.path}`;

    if (latestServerCode === null) {
      if (openScript.deletedOnServer) return false;
      if (openScript.code !== openScript.serverCode) {
        // Hard-deleted on the server but the tab has an unsaved draft. Keep
        // the draft instead of clobbering/losing it; the tab stays marked
        // unsaved and saving will recreate the file.
        openScript.deletedOnServer = true;
        SnackbarEvents.emit(
          `文件 ${label} 已在服务器上被删除。你的未保存草稿已保留；保存后将重新创建该文件。`,
          ToastVariant.WARNING,
          6000,
        );
        return true;
      }
      SnackbarEvents.emit(
        `文件 ${label} 已在服务器上被删除。编辑器标签页已关闭。`,
        ToastVariant.WARNING,
        5000,
      );
      closeScriptTab(index);
      return false;
    }

    if (!openScript.deletedOnServer && latestServerCode === openScript.serverCode) return false;

    if (latestServerCode === openScript.code) {
      // Server now matches local content (our own save, or someone else saved
      // the same content). Adopt it as the baseline without a warning.
      const changed = openScript.serverCode !== latestServerCode || openScript.deletedOnServer;
      openScript.serverCode = latestServerCode;
      openScript.deletedOnServer = false;
      return changed;
    }

    const hadLocalChanges = openScript.code !== openScript.serverCode;
    openScript.serverCode = latestServerCode;
    openScript.deletedOnServer = false;
    if (hadLocalChanges) {
      // Keep the local draft; last save wins when the player saves.
      SnackbarEvents.emit(
        `文件 ${label} 已在服务器上更新。你的未保存更改已保留，保存后将覆盖服务器上的内容。`,
        ToastVariant.WARNING,
        5000,
      );
      return true;
    }

    openScript.code = latestServerCode;
    if (openScript.model && !openScript.model.isDisposed() && openScript.model.getValue() !== latestServerCode) {
      openScript.model.setValue(latestServerCode);
    }
    if (currentScript === openScript) {
      if (editorRef.current && editorRef.current.getValue() !== latestServerCode) {
        editorRef.current.setValue(latestServerCode);
      }
      parseCode(latestServerCode);
    }
    return true;
  }

  /**
   * Reconcile open tabs against the latest server files. With a target, only
   * that file is checked; without one, all open tabs are verified (mount,
   * reconnect, snapshot updates).
   */
  function reconcileOpenScripts(target?: {
    hostname: string;
    filePath: ContentFilePath;
    action?: FileChangeAction;
  }): void {
    let changed = false;
    for (let index = openScripts.length - 1; index >= 0; index--) {
      const openScript = openScripts[index];
      if (!openScript) continue;
      if (target && (openScript.hostname !== target.hostname || openScript.path !== target.filePath)) continue;
      const latestServerCode = getServerCode(openScripts, index);
      if (applyServerStateToOpenScript(openScript, index, latestServerCode)) changed = true;
    }
    if (changed) rerender();
  }

  const reconcileRef = useRef(reconcileOpenScripts);
  reconcileRef.current = reconcileOpenScripts;

  // Mirror clients: when another client saves/deletes a file (fileChanged event
  // or snapshot file diff from hydrate), refresh tabs without local edits,
  // keep drafts with a warning, and close hard-deleted files.
  useEffect(() => {
    return EditorEvents.subscribe((hostname: string, filePath: ContentFilePath, action?: FileChangeAction) => {
      reconcileRef.current({ hostname, filePath, action });
    });
  }, []);

  // Reconnect or any snapshot update: verify all open tabs against the latest
  // server copy. This catches changes missed while the editor was unmounted and
  // direct writes such as terminal `cp`/`mv`/`rm`.
  useEffect(() => {
    return GameCycleEvents.subscribe(() => reconcileRef.current());
  }, []);

  const openFiles = useCallback(() => {
    if (editorRef.current === null) {
      return;
    }
    // Open current script. This happens when the player switch tabs and open the editor tab.
    if (props.files.size === 0 && currentScript !== null) {
      currentScript.regenerateModel();
      editorRef.current.setModel(currentScript.model);
      editorRef.current.setPosition(currentScript.lastPosition);
      editorRef.current.revealLineInCenter(currentScript.lastPosition.lineNumber);
      parseCode(currentScript.code);
      editorRef.current.focus();
      return;
    }

    // This happens when the player opens scripts by using nano/vim.
    for (const [filename, code] of props.files) {
      // Check if file is already opened
      const openScript = openScripts.find((script) => script.path === filename && script.hostname === props.hostname);
      if (openScript) {
        // Script is already opened
        if (openScript.model === undefined || openScript.model === null || openScript.model.isDisposed()) {
          openScript.regenerateModel();
        }

        currentScript = openScript;
        editorRef.current.setModel(openScript.model);
        editorRef.current.setPosition(openScript.lastPosition);
        editorRef.current.revealLineInCenter(openScript.lastPosition.lineNumber);
        parseCode(openScript.code);
      } else {
        // Open script
        const newScript = new OpenScript(
          filename,
          code,
          props.hostname,
          new monaco.Position(0, 0),
          makeModel(props.hostname, filename, code),
          props.vim,
        );
        openScripts.push(newScript);
        currentScript = newScript;
        editorRef.current.setModel(newScript.model);
        parseCode(newScript.code);
      }
    }

    editorRef.current.focus();
  }, [parseCode, props.files, props.hostname, props.vim]);

  useEffect(() => {
    openFiles();
  }, [openFiles]);

  // On initial mount/remount (after openFiles has restored models), verify all
  // open tabs against the latest server copy.
  useEffect(() => {
    reconcileRef.current();
  }, []);

  // When the editor is mounted
  function onMount(editor: IStandaloneCodeEditor): void {
    // Required when switching between site navigation (e.g. from Script Editor -> Terminal and back)
    // the `useEffect()` for vim mode is called before editor is mounted.
    editorRef.current = editor;

    openFiles();
  }

  // When the code is updated within the editor
  function updateCode(newCode?: string): void {
    if (newCode === undefined) return;
    // parseCode includes ram check and infinite loop detection
    parseCode(newCode);
    if (editorRef.current === null) return;
    const newPos = editorRef.current.getPosition();
    if (newPos === null) return;
    if (currentScript !== null) {
      currentScript.code = newCode;
      currentScript.lastPosition = newPos;
    }
  }

  function currentTabIndex(): number | undefined {
    if (currentScript) return openScripts.findIndex((openScript) => currentScript === openScript);
    return undefined;
  }

  function onTabClick(index: number): void {
    if (currentScript !== null) {
      // Save the current position of the cursor.
      const currentPosition = editorRef.current?.getPosition();
      if (currentPosition) {
        currentScript.lastPosition = currentPosition;
      }
      // Save currentScript to openScripts
      const curIndex = currentTabIndex();
      if (curIndex !== undefined) {
        openScripts[curIndex] = currentScript;
      }
    }

    currentScript = openScripts[index];

    if (editorRef.current !== null && openScripts[index] !== null) {
      if (!currentScript.model || currentScript.model.isDisposed()) {
        currentScript.regenerateModel();
      }
      editorRef.current.setModel(currentScript.model);
      editorRef.current.setPosition(currentScript.lastPosition);
      editorRef.current.revealLineInCenter(currentScript.lastPosition.lineNumber);
      parseCode(currentScript.code);
      editorRef.current.focus();
    }
    removeOutlineOfEditor();
  }

  function onTabClose(index: number): void {
    // See if the script on the server is up to date
    const closingScript = openScripts[index];
    if (!closingScript) return;
    const savedScriptCode = closingScript.code;

    if (isUnsavedFile(openScripts, index)) {
      PromptEvent.emit({
        txt: `要将更改保存到 ${closingScript.hostname} 上的 ${closingScript.path} 吗？`,
        resolve: (result: boolean | string) => {
          if (result) {
            // Save changes
            closingScript.code = savedScriptCode;
            saveScript(closingScript);
          }
        },
      });
    }
    closeScriptTab(index);
  }

  function onTabUpdate(index: number): void {
    const openScript = openScripts[index];
    if (!openScript) return;
    const serverScriptCode = getServerCode(openScripts, index);
    if (serverScriptCode === null) {
      SnackbarEvents.emit(
        `文件 ${openScript.hostname}:/${openScript.path} 在服务器上已不存在。`,
        ToastVariant.WARNING,
        5000,
      );
      return;
    }

    if (openScript.code !== serverScriptCode) {
      PromptEvent.emit({
        txt:
          "要用服务器上 " +
          openScript.path +
          " 的内容覆盖当前编辑器中的内容吗？此操作无法撤销。",
        resolve: (result: boolean | string) => {
          if (result) {
            // Save changes
            openScript.code = serverScriptCode;

            // Switch to target tab
            onTabClick(index);

            if (editorRef.current !== null && openScript !== null) {
              if (openScript.model === undefined || openScript.model.isDisposed()) {
                openScript.regenerateModel();
              }
              editorRef.current.setModel(openScript.model);

              editorRef.current.setValue(openScript.code);
              parseCode(openScript.code);
              editorRef.current.focus();
            }
          }
        },
      });
    }
  }

  function onOpenNextTab(step: number): void {
    // Go to the next tab (to the right). Wraps around when at the rightmost tab
    const currIndex = currentTabIndex();
    if (currIndex !== undefined) {
      const nextIndex = (currIndex + step) % openScripts.length;
      onTabClick(nextIndex);
    }
  }

  function onOpenPreviousTab(step: number): void {
    // Go to the previous tab (to the left). Wraps around when at the leftmost tab
    const currIndex = currentTabIndex();
    if (currIndex !== undefined) {
      let nextIndex = currIndex - step;
      while (nextIndex < 0) {
        nextIndex += openScripts.length;
      }
      onTabClick(nextIndex);
    }
  }

  function onCloseCurrentTab(): void {
    const currIndex = currentTabIndex();
    if (currIndex !== undefined) {
      onTabClose(currIndex);
    }
  }

  function onUnmountEditor() {
    if (!currentScript) {
      return;
    }
    // Save the current position of the cursor.
    const currentPosition = editorRef.current?.getPosition();
    if (currentPosition) {
      currentScript.lastPosition = currentPosition;
    }
  }

  const { statusBarRef } = useVimEditor({
    editor: editorRef.current,
    vim: currentScript !== null ? currentScript.vimMode : props.vim,
    onSave: async () => {
      await save();
    },
    onOpenNextTab,
    onOpenPreviousTab,
    onCloseCurrentTab,
  });

  useEffect(() => {
    if (currentScript !== null) {
      const tabIndex = currentTabIndex();
      if (typeof tabIndex === "number") onTabClick(tabIndex);
      parseCode(currentScript.code);
    }
    // disable eslint because we want to run this only once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div
        style={{
          display: currentScript !== null ? "flex" : "none",
          height: "100%",
          width: "100%",
          flexDirection: "column",
        }}
      >
        <Tabs
          scripts={openScripts}
          currentScript={currentScript}
          onTabClick={onTabClick}
          onTabClose={onTabClose}
          onTabUpdate={onTabUpdate}
        />
        <div style={{ flex: "0 0 5px" }} />
        <Editor onMount={onMount} onChange={updateCode} onUnmount={onUnmountEditor} />

        {statusBarRef.current}

        <Toolbar
          onSave={async () => {
            await save();
          }}
          onRun={run}
          editor={editorRef.current}
          onBeautify={beautify}
        />
      </div>
      {!currentScript && <NoOpenScripts />}
    </>
  );
}

// Called every time script editor is opened
export function ScriptEditorRoot(props: IProps) {
  return (
    <ScriptEditorContextProvider>
      <Root {...props} />
    </ScriptEditorContextProvider>
  );
}
