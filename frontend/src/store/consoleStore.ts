import { computed, reactive } from 'vue'
import { defineStore } from 'pinia'
import type {
  InspectorTab,
  LayerKey,
  ModalKind,
  ResultTab,
  SelectedObject,
  ToastMessage,
} from '../types'

interface ConsoleState {
  layers: Record<LayerKey, boolean>
  toggleLayer: (key: LayerKey) => void
  resultTab: ResultTab
  setResultTab: (tab: ResultTab) => void
  inspectorTab: InspectorTab
  setInspectorTab: (tab: InspectorTab) => void
  selectedUavId: string
  selectUav: (id: string) => void
  selectedObject: SelectedObject
  setSelectedObject: (object: SelectedObject) => void
  modal: ModalKind
  openModal: (modal: Exclude<ModalKind, null>) => void
  closeModal: () => void
  toast: ToastMessage | null
  showToast: (toast: Omit<ToastMessage, 'id'>) => void
  clearToast: () => void
}

export let modalTrigger: HTMLElement | null = null
const useConsoleState = defineStore('console', () => {
  const set=(update:Partial<ConsoleState>|((state:ConsoleState)=>Partial<ConsoleState>)):void=>{Object.assign(state,typeof update==='function'?update(state):update)}
  const state=reactive<ConsoleState>({
  layers: {
    buildings: true,
    coverage: true,
    links: true,
    nfz: true,
    route: true,
  },
  toggleLayer: (key) =>
    set((state) => ({ layers: { ...state.layers, [key]: !state.layers[key] } })),
  resultTab: 'coverage',
  setResultTab: (resultTab) => set({ resultTab }),
  inspectorTab: 'params',
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  selectedUavId: 'uav-02',
  selectUav: (selectedUavId) => set({ selectedUavId }),
  selectedObject: { type: 'uav', id: 'uav-02', name: 'UAV-02' },
  setSelectedObject: (selectedObject) => set({ selectedObject }),
  modal: null,
  openModal: (modal) => set((state) => {
    if (!state.modal && document.activeElement instanceof HTMLElement && !document.activeElement.closest('[role="dialog"]')) modalTrigger = document.activeElement
    return { modal }
  }),
  closeModal: () => set({ modal: null }),
  toast: null,
  showToast: (toast) => set({ toast: { ...toast, id: Date.now() } }),
  clearToast: () => set({ toast: null }),
})
  return {state}
})
export function useConsoleStore<T>(select:(state:ConsoleState)=>T) {
  const store=useConsoleState()
  return computed(()=>select(store.state))
}
