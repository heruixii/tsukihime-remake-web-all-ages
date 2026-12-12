import { history, PageEntry, SceneEntry } from './history';
import { ScriptPlayer } from "engine/ScriptPlayer";
import { JSONDiff, PartialJSON } from "@tsukiweb/common/types";
import { versionsCompare } from "@tsukiweb/common/utils/utils";
import { phaseTexts } from "translation/assets";
import { noBb } from "@tsukiweb/common/utils/Bbcode";
import { SavesManager as SavesManagerBase, SaveState as SSBase } from "@tsukiweb/common/script/saves"
import { updateSave } from "./savestates-update";
import { Graphics } from "@tsukiweb/common/graphics";
import { settings, viewedScene } from './settings';
import { APP_VERSION, SAVE_EXT } from 'app/utils/constants';
import { SCREEN, displayMode } from 'app/utils/display';
import { LabelName } from 'app/utils/types';

//##############################################################################
//#region                       TYPES & CONSTANTS
//##############################################################################

type SaveStateId = number
export const QUICK_SAVE_ID: SaveStateId = 0

type DefaultPageContext = ReturnType<typeof ScriptPlayer.defaultPageContext>
type DefaultBlockContext = ReturnType<typeof ScriptPlayer.defaultBlockContext>

type SSList<T extends PartialJSON, Default extends PartialJSON<T>> = []
  | [JSONDiff<T, Default>]
  | [JSONDiff<T, Default>, ...PartialJSON<T>[], JSONDiff<T, Default>] 

export type SaveState = SSBase & {
  scenes: SSList<SceneEntry, DefaultBlockContext>
  pages: SSList<PageEntry, DefaultPageContext>
  graphics?: Graphics
}

//#endregion ###################################################################
//#region                          SAVES MANAGER
//##############################################################################

class SavesManager extends SavesManagerBase<SaveState> {

  protected override get app_version() { return APP_VERSION }
  protected override get save_ext()    { return SAVE_EXT    }

  protected override import(saves: [number, SaveState][]|{version:string, saveStates:SaveState[]}) {
    if (Array.isArray(saves)) { // < v0.4.0
      saves = {
        version: '0.3.6',
        saveStates: saves.map(([id, save])=>
          (id != save.date) ? {id, ...save} : save)
      }
    }
    saves.version = APP_VERSION
    const list = saves.saveStates ?? []
    // Fast synchronous restore for modern saves (>= 0.8.0) so TitleMenu immediately sees
    // all saves on the very first React render with zero async microtask race!
    const allModern = list.every(
      (s) => s && typeof s === 'object' && !Array.isArray(s)
        && typeof s.version === 'string' && versionsCompare(s.version, '0.8.0') >= 0
        && Object.hasOwn(s, 'pages')
    )
    if (allModern) {
      return super.add(...list)
    }
    return super.import(saves)
  }

  override async add(...saves: (SaveState[]|[number, SaveState][])) {
    const resolvedSaves = await Promise.all(
      saves.map(async (save)=> {
        let id
        if (Array.isArray(save)) {
          [id, save] = save
          if (id != save.date)
            save = {id, ...save}
        } else {
          id = save.id ?? save.date
        }
        save = await updateSave(save)
        if (!Object.hasOwn(save, 'pages'))
          throw Error(`Ill-formed save`)
        return save
      })
    )
    
    return super.add(...resolvedSaves)
  }
}

export const savesManager = new SavesManager("savestates")
if (typeof window !== "undefined") {
  window.savesManager = savesManager
}

//#endregion ###################################################################
//#region                          SAVE & LOAD
//##############################################################################

let newGameStarted = false

export function newGame() {
  history.loadSaveState({scenes: [{label: 'openning'}], pages: []})
  newGameStarted = true
  displayMode.screen = SCREEN.WINDOW
}

/**
 * Returns true if the game was started from {@link newGame}, then resets the flag
 */
export function consumeNewGame() {
  const value = newGameStarted
  newGameStarted = false
  return value
}

export async function continueGame() {
  // restart from beginning of last visisted page ...
  const lastSave = history.pagesLength ? history.createSaveState()
              // or from last saved game
              : savesManager.getLastSave()
  if (lastSave) {
    history.loadSaveState(lastSave)
    displayMode.screen = SCREEN.WINDOW
  }
}

/**
 * Play the specified scene
 * @param scene scene to play
 * @param extra if true, the game will not take place in the base game and won't have access to the flowchart
 * @param singleScene if true, the script will only play the selected scene/block, and save will be disabled
 * @param viewedOnly if true, the scene will only be played if it has been viewed by the player. Default is true.
 */
export function playScene(scene: LabelName,
  {
    singleScene = false,
    extra = false,
    viewedOnly = true,
    flags,
    points,
  }: {
    singleScene?: boolean
    extra?: boolean
    viewedOnly?: boolean
    flags?: string[]
    points?: Partial<Record<import("app/utils/types").CharId, number>>
  }) {
  if (viewedOnly && !viewedScene(scene) && !settings.unlockEverything) {
    console.warn(`Can't play "${scene}" because it has not been viewed yet.`)
    return
  }
  history.clear()
  const obj = {
    label: scene,
    ...(singleScene ? {singleScene: true} : {}),
    ...(extra ? {extra: true} : {}),
    ...(flags && flags.length > 0 ? {flags} : {}),
    ...(points ? {points} : {}),
  }
  history.loadSaveState({scenes: [obj], pages: []})
  displayMode.screen = SCREEN.WINDOW
}

/**
 * sort savestates quick save first, then from most recent to oldest
 */
export function compareSaveStates(ss1: SaveState, ss2: SaveState) {
	return ss1.id == QUICK_SAVE_ID ? -1 : ss2.id == QUICK_SAVE_ID ? 1
		: (ss2.date ?? 0) - (ss1.date ?? 0)
}

/**
 * Compute the text to be displayed for saves created during phase transitions
 */
export function savePhaseTexts(saveState: SaveState): string[] {
	const { route, routeDay, day } = {
		...ScriptPlayer.defaultPageContext().phase,
		...saveState.pages.at(-1)?.phase,
	}
	return phaseTexts(route, routeDay, day).map(noBb)
}

