/**
 * Phase-2 server-side action registry: Go.
 *
 * Handlers receive plain JSON arguments from the client, resolve the real
 * game objects here and delegate to the original helpers/methods.
 */
import type { ActionHandler } from "./world";

import { GoColor, GoOpponent, GoValidity } from "@enums";

import { Go } from "../../Go/Go";
import {
  clearAllPointHighlights,
  evaluateIfMoveIsValid,
} from "../../Go/boardAnalysis/boardAnalysis";
import { handleNextTurn, resetGoPromises, showWorldDemon } from "../../Go/boardAnalysis/goAI";
import { resetWinstreak } from "../../Go/boardAnalysis/scoring";
import { getNewBoardState, makeMove, passTurn } from "../../Go/boardState/boardState";
import { boardSizes } from "../../Go/Constants";
import { exceptionAlert } from "../../utils/helpers/exceptionAlert";

import { requireInteger, requireString } from "./helpers";

// ---------------------------------------------------------------------------
// Go helpers
// ---------------------------------------------------------------------------

function getGoColor(value: unknown): GoColor.black | GoColor.white {
  if (value !== GoColor.black && value !== GoColor.white) {
    throw new Error(`Invalid Go color: ${String(value)}`);
  }
  return value;
}

function scheduleGoTurn(): void {
  void handleNextTurn(Go.currentGame, false).catch((error: unknown) => exceptionAlert(error));
}

// ---------------------------------------------------------------------------
// Action registry
// ---------------------------------------------------------------------------

export const actions: Record<string, ActionHandler> = {
  "go.makeMove": (xValue: unknown, yValue: unknown, colorValue: unknown) => {
    const x = requireInteger(xValue, "x");
    const y = requireInteger(yValue, "y");
    const color = getGoColor(colorValue);
    const boardState = Go.currentGame;
    if (boardState.previousPlayer === null) throw new Error("The game is complete, please start a new subnet to continue.");
    if (boardState.previousPlayer === color) throw new Error("It is not your turn to play.");
    const validity = evaluateIfMoveIsValid(boardState, x, y, color);
    if (validity !== GoValidity.valid) throw new Error(`Invalid move: ${validity}`);
    if (!makeMove(boardState, x, y, color)) throw new Error(`Invalid move: ${x},${y}`);
    scheduleGoTurn();
    return true;
  },

  "go.passTurn": (colorValue: unknown) => {
    const color = getGoColor(colorValue);
    const boardState = Go.currentGame;
    if (boardState.previousPlayer === null) throw new Error("The game is complete");
    if (boardState.previousPlayer === color) throw new Error("It is not your turn to play.");
    passTurn(boardState, color);
    const gameOver = boardState.previousPlayer === null;
    if (!gameOver) scheduleGoTurn();
    return { gameOver };
  },

  "go.newGame": (boardSizeValue: unknown, opponentValue: unknown) => {
    const boardSize = requireInteger(boardSizeValue, "boardSize");
    const opponent = requireString(opponentValue, "opponent") as GoOpponent;
    if (!Object.values(GoOpponent).includes(opponent)) throw new Error(`Unknown Go opponent: ${opponent}`);
    if (!boardSizes.includes(boardSize)) throw new Error(`Invalid subnet size: ${boardSize}`);
    if (opponent === GoOpponent.w0r1d_d43m0n && !showWorldDemon()) {
      throw new Error("This opponent has not been discovered yet");
    }

    const oldBoardState = Go.currentGame;
    if (oldBoardState.previousPlayer !== null && oldBoardState.previousBoards.length) {
      resetWinstreak(oldBoardState.ai, false);
    }
    Go.currentGame = getNewBoardState(boardSize, opponent, true);
    resetGoPromises();
    clearAllPointHighlights(Go.currentGame);
    return true;
  },
};
