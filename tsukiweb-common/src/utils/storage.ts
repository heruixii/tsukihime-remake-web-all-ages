import { JSONObject, NoMethods, PartialJSON } from "../types";
import { deepAssign, jsonDiff, jsonMerge } from "./utils";

export abstract class Stored {
  #storage: Storage | null
  #storageName: string

  constructor(name: string, session: boolean, saveOnBlur: boolean = false) {
    try {
      this.#storage = session ? sessionStorage : localStorage
    } catch {
      this.#storage = null
    }
    this.#storageName = name
    if (saveOnBlur) {
      document.addEventListener("visibilitychange", ()=> {
        if (document.visibilityState == "hidden") {
          this.saveToStorage()
        }
      })
    }
  }

  protected saveToStorage() {
    if (!this.#storage) return
    try {
      const data = this.serializeToStorage()
      if (data == null)
        this.deleteStorage()
      else
        this.#storage.setItem(this.#storageName, data)
    } catch (err) {
      console.warn(`[Storage] Failed to save "${this.#storageName}":`, err)
    }
  }

  protected restoreFromStorage() {
    if (!this.#storage) return
    try {
      const storedStr = this.#storage.getItem(this.#storageName)
      if (storedStr !== null)
        this.deserializeFromStorage(storedStr)
    } catch (err) {
      console.warn(`[Storage] Failed to restore "${this.#storageName}":`, err)
    }
  }
  
  deleteStorage() {
    if (!this.#storage) return
    try {
      this.#storage.removeItem(this.#storageName)
    } catch {
      // ignore storage errors
    }
  }
  
  storageExists(): boolean {
    if (!this.#storage) return false
    try {
      return this.#storage.getItem(this.#storageName) !== null
    } catch {
      return false
    }
  }

  protected abstract serializeToStorage(): string|null
  protected abstract deserializeFromStorage(str: string): void

}

export class StoredJSON extends Stored {

  #diffRef?: NoMethods<this>
  #attributes?: (keyof NoMethods<this>)[]

  protected listAttributes(refresh: boolean = false): (keyof NoMethods<this>)[] {
    if (refresh || !this.#attributes) {
      let jsonAttrs = []
      let obj = this
      while (obj.constructor != StoredJSON) {
        let attrs = Object.keys(obj)
        for (let attr of attrs) {
          const desc = Object.getOwnPropertyDescriptor(obj, attr)
          if (!(desc!.get || desc!.set) && desc!.writable
              && !(desc!.value instanceof Function))
            jsonAttrs.push(attr)
        }
        obj = Object.getPrototypeOf(obj)
      }
      this.#attributes = jsonAttrs as (keyof NoMethods<this>)[]
    }
    return this.#attributes
  }

  setDiffReference(obj: Readonly<NoMethods<this>>) {
    this.#diffRef = deepAssign({}, obj)
  }

  setAsDiffReference() {
    this.setDiffReference(Object.fromEntries(
      this.listAttributes().map(key=>[key, this[key]])
    ) as unknown as NoMethods<this>)
  }
  getReference(): Readonly<NoMethods<this>>|undefined {
    return this.#diffRef
  }

  getDiff() {
    let obj = this.convertToJSONObject()
    if (this.#diffRef)
      obj = jsonDiff(obj, this.#diffRef as JSONObject) as JSONObject
    return obj
  }

  protected restore(diff: JSONObject | PartialJSON) {
    if (this.#diffRef)
      diff = jsonMerge(diff, this.#diffRef)
    deepAssign(this, diff)
  }

  protected convertToJSONObject(): JSONObject {
    const attrs = this.listAttributes()
    const entries = attrs.map(key=>[key, this[key]])
    return Object.fromEntries(entries) as JSONObject
  }

  protected serializeToStorage(): string|null {
    return JSON.stringify(this.getDiff())
  }

  protected deserializeFromStorage(str: string): void {
    this.restore(JSON.parse(str))
  }
}

export class ValueStorage<T> extends Stored {
  private _val: T|undefined
  private _stringify: (v: T) => string|null
  private _parse: (v: string) => T

  constructor(name: string, session: boolean,
              stringify: (v: T)=> string|null, parse: (v: string)=> T,
              onBlur?: ()=>(T|undefined|void)) {
    super(name, session, onBlur != undefined)
    this._stringify = stringify
    this._parse = parse
    this._val = undefined
  }

  set(value: T) {
    this._val = value
    this.saveToStorage()
    this._val = undefined
  }

  get(): T | undefined {
    this.restoreFromStorage()
    const value = this._val
    this._val = undefined
    return value
  }

  protected override serializeToStorage(): string | null {
    return this._stringify(this._val!)
  }
  protected override deserializeFromStorage(str: string): void {
    this._val = this._parse(str)
  }
}