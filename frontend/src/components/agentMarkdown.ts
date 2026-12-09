import { h, type VNode } from 'vue';

function inline(text: string): (string | VNode)[] {
    return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, index) => {
        if (index % 2 && part.startsWith('`')) return h('code', part.slice(1, -1));
        if (index % 2) return h('strong', inline(part.slice(2, -2)));
        return part.replace(/审查：true\b/g, '审查：通过').replace(/审查：false\b/g, '审查：未通过');
    });
}

const heading = /^\s*(#{1,6})\s+(.+)$/;
const listItem = /^\s*([-+*]|(\d{1,9})\.)\s+(.+)$/;
const fence = /^\s*(`{3,})([^`]*)$/;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());

function tableHeading(line: string, separator?: string) {
    if (!line.includes('|') || !separator) return false;
    const columns = cells(line), dividers = cells(separator);
    return columns.length > 1 && columns.length === dividers.length && dividers.every(cell => /^:?-{3,}:?$/.test(cell));
}

/** Model output is untrusted. Map a limited Markdown grammar to fixed elements and text children. */
export function renderAgentMarkdown(text: string): VNode[] {
    const lines = text.split(/\r\n?|\n/), blocks: VNode[] = [];
    const startsBlock = (i: number) => fence.test(lines[i]) || heading.test(lines[i]) || listItem.test(lines[i]) || tableHeading(lines[i], lines[i + 1]);
    for (let i = 0; i < lines.length;) {
        const line = lines[i++];
        if (!line.trim()) continue;
        const code = line.match(fence);
        if (code) {
            const content: string[] = [];
            const close = new RegExp('^\\s*`{' + code[1].length + ',}\\s*$');
            while (i < lines.length && !close.test(lines[i])) content.push(lines[i++]);
            if (i < lines.length) i++;
            blocks.push(h('pre', [h('code', content.join('\n'))]));
            continue;
        }
        const title = line.match(heading);
        if (title) {
            blocks.push(h(title[1].length < 4 ? 'h3' : 'h4', inline(title[2])));
            continue;
        }
        const first = line.match(listItem);
        if (first) {
            const ordered = first[2] !== undefined;
            const items = [h('li', inline(first[3]))];
            for (let item = lines[i]?.match(listItem); item && (item[2] !== undefined) === ordered; item = lines[++i]?.match(listItem))
                items.push(h('li', inline(item[3])));
            blocks.push(h(ordered ? 'ol' : 'ul', ordered ? {start: Number(first[2])} : null, items));
            continue;
        }
        if (tableHeading(line, lines[i])) {
            const columns = cells(line);
            const rows: VNode[] = [];
            i++;
            while (i < lines.length && lines[i].includes('|') && !startsBlock(i)) {
                const row = cells(lines[i]);
                if (row.length !== columns.length) break;
                rows.push(h('tr', row.map(cell => h('td', inline(cell)))));
                i++;
            }
            blocks.push(h('div', {class: 'agent-table-scroll'}, [h('table', [
                h('thead', [h('tr', columns.map(cell => h('th', {scope: 'col'}, inline(cell))))]), h('tbody', rows),
            ])]));
            continue;
        }
        const paragraph = inline(line);
        while (i < lines.length && lines[i].trim() && !startsBlock(i)) paragraph.push(h('br'), ...inline(lines[i++]));
        blocks.push(h('p', paragraph));
    }
    return blocks;
}
