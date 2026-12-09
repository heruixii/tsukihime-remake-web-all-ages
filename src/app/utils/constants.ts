import sceneAttrs from '@assets/game/scene_attrs.json'
import { PartialRecord } from '@tsukiweb/common/types'
import { ThumbnailsGraphics } from '@tsukiweb/common/graphics'
import { CharId, SceneName } from './types';
import { version } from '../../../package.json'

export const APP_VERSION = import.meta.env.VITE_PACKAGE_VERSION || version

export const SAVE_EXT = "thweb"
export const FULLSAVE_EXT = "thfull"
export const HISTORY_MAX_PAGES = 20
export const APP_INFO = {
  TITLE_ZH: "月姬 · 重制版",
  TITLE_EN: "Tsukihime Remaster",
  REMASTER_VERSION: "Remaster v1.9.5",
  AUTHOR: "ALTIRKIE",
  REMAKE_URL: "http://typemoon.com/products/tsukihime/",
  PLUS_DISC_VNDB: "https://vndb.org/v49"
}

export const CHARS: CharId[] = ['ark', 'cel', 'aki', 'his', 'koha']

export const SCENE_ATTRS: {
  'scene-names': PartialRecord<SceneName, string>,
  'scene-graphs': PartialRecord<SceneName, ThumbnailsGraphics>,
  'scene-deadEnds': Array<SceneName>,
  'scene-osiete': Array<SceneName>,
} = sceneAttrs as any
