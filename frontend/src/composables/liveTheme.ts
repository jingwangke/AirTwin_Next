import { inject, ref, type InjectionKey, type Ref } from 'vue'

export const liveDarkKey: InjectionKey<Readonly<Ref<boolean>>> = Symbol('live-dark')
export const useLiveDark = () => inject(liveDarkKey, () => ref(false), true)
