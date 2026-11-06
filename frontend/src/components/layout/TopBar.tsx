import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import { Bell, ChevronDown, HelpCircle, Search } from "lucide-vue-next";
import { useConsoleStore } from '../../store/consoleStore';
import { USE_MOCK } from '../../api/client';
import type { ProjectInfo } from '../../types';
export const TopBar = defineComponent((props: {
    project: ProjectInfo;
    runId: string;
}, { slots }) => {
    const openModal = useConsoleStore((state) => state.openModal);
    const showToast = useConsoleStore((state) => state.showToast);
    return () => {
        return (<header class="topbar">
      <div class="brand">
        <div class="logo" aria-hidden>
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M5 18 12 5l7 13" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M8.2 13h7.6" stroke="white" stroke-width="1.8" stroke-linecap="round"/>
            <circle cx="12" cy="5" r="1.5" fill="white"/>
          </svg>
        </div>
        <div>
          <div class="brand-name">AirTwin</div>
          <div class="brand-sub">LOW-ALTITUDE DIGITAL TWIN</div>
        </div>
      </div>
      <span class="v-div"/>
      <button type="button" class="project-switch" onClick={() => showToast.value({ title: '项目切换器：可接入 /projects 列表', tone: 'info' })}>
        <span>
          <span class="p-label">当前项目</span>
          <span class="p-name">{props.project.name}</span>
        </span>
        <ChevronDown size={11}/>
      </button>
      <div class="crumb"><span>仿真</span><span class="sep">/</span><b>{props.runId}</b><span class="sep">/</span><span>运行详情</span></div>
      <div class="top-spacer"/>
      <button type="button" class="search" onClick={() => openModal.value('command')}>
        <Search size={13}/>
        <span>搜索场景、运行、对象</span>
        <span class="kbd">⌘K</span>
      </button>
      <span class="env-chip"><span class="dot"/>{USE_MOCK ? 'MOCK · 演示数据' : 'API · 真实数据'}</span>
      <button type="button" class="icon-button" aria-label="帮助" onClick={() => showToast.value({ title: '快捷键与文档入口', detail: '⌘K 搜索 · ⌘↵ 运行 · Esc 关闭弹窗', tone: 'info' })}>
        <HelpCircle size={14}/>
      </button>
      <button type="button" class="icon-button" aria-label="通知（待接入）" onClick={() => showToast.value({ title: '通知接口待接入', tone: 'info' })}>
        <Bell size={14}/>
      </button>
      <button type="button" class="avatar" aria-label="账户菜单" onClick={() => showToast.value({ title: '账户：L', detail: '个人设置与退出登录待接入', tone: 'info' })}>
        L
      </button>
    </header>);
    };
}, { name: "TopBar", props: ["project", "runId"], inheritAttrs: false });
