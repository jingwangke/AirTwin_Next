import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { FileCheck2, Upload } from "lucide-vue-next";
export const FilePicker = defineComponent((props: {
    label: string;
    hint: string;
    accept: string;
    file: File | null;
    onChange: (file: File | null) => void;
    disabled?: boolean;
    actionText?: string;
    resetAfterChange?: boolean;
}, { slots }) => {
    const id = useId();
    return () => {
        return <div class="file-field">
    <label for={id}>{props.label}</label>
    <div class={`file-picker ${props.file ? 'has-file' : ''}`}>
      {props.file ? <FileCheck2 size={21}/> : <Upload size={21}/>}
      <div><strong title={props.file?.name}>{props.file?.name ?? props.actionText ?? '选择文件'}</strong><small>{props.file ? `${(props.file.size / 1024).toFixed(1)} KB · 点击替换` : props.hint}</small></div>
      <input id={id} aria-describedby={`${id}-hint`} type="file" accept={props.accept} disabled={(props.disabled ?? false)} onChange={(e: Event) => {
          const input=e.currentTarget as HTMLInputElement;
          props.onChange(input.files?.[0]??null);
          if(props.resetAfterChange)input.value='';
      }}/>
    </div>
    <span id={`${id}-hint`} class="sr-only">{props.hint}</span>
  </div>;
    };
}, { name: "FilePicker", props: ["label", "hint", "accept", "file", "onChange", "disabled", "actionText", "resetAfterChange"], inheritAttrs: false });
