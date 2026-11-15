import { confirmDialog } from './AppDialog';
import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { pid, spring, type Page } from '../api/spring';
interface Asset {
    id: string;
    filename: string;
    kind: string;
    byte_size: number;
}
interface Usage {
    fileCount: number;
    byteSize: number;
    maxFiles: number;
    maxBytes: number;
}
const errorText = (e: unknown) => e instanceof Error ? e.message : '操作失败';
export const BuildingAssets = defineComponent((props: {
    project: string;
    scene: string;
    version?: number;
}, { slots }) => {
    const root = computed(() => pid(props.project)), cache = useQueryClient(), input = shallowRef<HTMLInputElement | null>(null);
    const file = shallowRef<File | null>(null), setFile = (next: typeof file.value | ((previous: typeof file.value) => typeof file.value)) => { file.value = typeof next === "function" ? (next as (previous: typeof file.value) => typeof file.value)(file.value) : next; }, page = shallowRef(1), setPage = (next: typeof page.value | ((previous: typeof page.value) => typeof page.value)) => { page.value = typeof next === "function" ? (next as (previous: typeof page.value) => typeof page.value)(page.value) : next; }, notice = shallowRef(''), setNotice = (next: typeof notice.value | ((previous: typeof notice.value) => typeof notice.value)) => { notice.value = typeof next === "function" ? (next as (previous: typeof notice.value) => typeof notice.value)(notice.value) : next; };
    const files = reactive(useQuery(computed(() => ({ queryKey: ['assets', props.project, page.value], queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<Page<Asset>>(`${root.value}/assets?page=${page.value}&size=20`, { signal }), retry: false }))));
    const usage = reactive(useQuery(computed(() => ({ queryKey: ['asset-usage', props.project], queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<Usage>(`${root.value}/assets/usage`, { signal }), retry: false }))));
    const refresh = () => { void cache.invalidateQueries({ queryKey: ['assets', props.project] }); void cache.invalidateQueries({ queryKey: ['asset-usage', props.project] }); };
    const upload = reactive(useMutation({ mutationFn: async () => {
            if (!file.value || file.value.size < 1 || file.value.size > 5000000)
                throw new Error('请选择 1–5,000,000 字节的建筑文件');
            const name = file.value.name.toLowerCase(), kind = name.endsWith('.zip') ? 'BUILDINGS_SHP_ZIP' : /\.(geojson|json)$/.test(name) ? 'BUILDINGS_GEOJSON' : null;
            if (!kind)
                throw new Error('支持 GeoJSON / JSON 或含 SHP 配套文件的 ZIP');
            const form = new FormData();
            form.append('kind', kind);
            form.append('file', file.value);
            return spring<Asset>(`${root.value}/assets`, { method: 'POST', body: form });
        }, onSuccess: () => {
            setFile(null);
            if (input.value)
                input.value.value = '';
            setNotice('文件已保存。上传不代表几何校验通过，请绑定场景后执行校验。');
            refresh();
        } }));
    const bind = reactive(useMutation({ mutationFn: async (asset: Asset) => {
            if (!props.scene || !props.version)
                throw new Error('请先选择场景');
            const snapshot = await spring<{
                version: number;
                document: Record<string, unknown>;
            }>(`${root.value}/scenes/${encodeURIComponent(props.scene)}?version=${props.version}`);
            return spring<{
                version: number;
            }>(`${root.value}/scenes/${encodeURIComponent(props.scene)}`, { method: 'PUT', body: JSON.stringify({ expectedVersion: props.version, document: { ...snapshot.document, buildingAssetId: asset.id, cityMapRegion:null } }) });
        }, onSuccess: r => { setNotice(`已保存场景 v${r.version}。旧无线图仍属旧版本，请重新计算。`); void cache.invalidateQueries({ queryKey: ['live-scenes', props.project] }); void cache.invalidateQueries({ queryKey: ['live-scene', props.project] }); } }));
    const remove = reactive(useMutation({ mutationFn: (id: string) => spring(`${root.value}/assets/${encodeURIComponent(id)}`, { method: 'DELETE' }), onSuccess: () => { setNotice('文件已删除'); refresh(); } }));
    const busy = computed(() => upload.isPending || bind.isPending || remove.isPending);
    const error = computed(() => files.error || usage.error || upload.error || bind.error || remove.error);
    return () => {
        return <section><h3>建筑文件</h3><p>GeoJSON 或 SHP ZIP；上传后手动绑定选定场景，保存为新版本，不覆盖历史。</p>
    {usage.data && <p>已用 {usage.data.fileCount}/{usage.data.maxFiles} 文件，{(usage.data.byteSize / 1000000).toFixed(2)}/{usage.data.maxBytes / 1000000} MB</p>}
    <form onSubmit={(e: any) => { e.preventDefault(); setNotice(''); upload.mutate(); }}><label>选择建筑文件<input ref={input} type="file" accept=".geojson,.json,.zip" disabled={busy.value} onChange={(e: any) => setFile(e.target.files?.[0] ?? null)}/></label><button class="btn secondary" disabled={!file.value || busy.value}>{upload.isPending ? '上传中…' : '上传文件'}</button></form>
    {error.value && <p class="live-error" role="alert">{errorText(error.value)}</p>}{notice.value && <p role="status">{notice.value}</p>}
    <button type="button" onClick={refresh}>刷新文件列表</button>{files.isPending && <p>加载文件…</p>}{files.data?.total === 0 && <p>暂无文件</p>}
    {files.data?.rows.map(a => <div class="queue-card" key={a.id}><b>{a.filename}</b><span>{a.byte_size.toLocaleString()} 字节 · {a.kind}</span><div>
      <button class="btn secondary" disabled={busy.value || !props.version || !a.kind.startsWith('BUILDINGS_')} onClick={async () => {
                    if (await confirmDialog(`将 ${a.filename} 绑定到当前场景并创建新版本？`)) {
                        setNotice('');
                        bind.mutate(a);
                    }
                }}>绑定场景</button>
      <button class="btn secondary" disabled={busy.value} onClick={async () => {
                    if (await confirmDialog(`永久删除 ${a.filename}？被历史版本引用的文件无法删除。`)) {
                        setNotice('');
                        remove.mutate(a.id);
                    }
                }}>删除</button>
    </div></div>)}
    <div class="live-actions"><button disabled={page.value === 1} onClick={async () => setPage(page.value - 1)}>上一页</button><span>{page.value}</span><button disabled={!files.data || page.value * 20 >= files.data.total} onClick={async () => setPage(page.value + 1)}>下一页</button></div>
  </section>;
    };
}, { name: "BuildingAssets", props: ["project", "scene", "version"], inheritAttrs: false });
