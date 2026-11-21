export type OptionChoice = { id: string; name: string; price_satang: number; sold_out: boolean };
export type OptionGroup = { id: string; name: string; min: number; max: number; choices: OptionChoice[] };
export type CartLine = { key: string; itemId: string; choiceIds: string[]; note: string; qty: number };
type Priced = { price_satang: number; options: OptionGroup[] };

export const lineKey = (itemId: string, choiceIds: string[], note: string) => `${itemId}|${[...choiceIds].sort().join(",")}|${note}`;

export const chosen = (item: Priced, choiceIds: string[]) => item.options.flatMap((g) => g.choices.filter((c) => choiceIds.includes(c.id)));

export const unitPrice = (item: Priced, choiceIds: string[]) => item.price_satang + chosen(item, choiceIds).reduce((sum, c) => sum + c.price_satang, 0);

export const groupRule = (g: OptionGroup) => (g.min > 0 ? (g.max > g.min ? `ต้องเลือก ${g.min}–${g.max}` : g.min > 1 ? `ต้องเลือก ${g.min}` : "ต้องเลือก 1") : g.max > 1 ? `เลือกได้สูงสุด ${g.max}` : "ไม่บังคับ");

export const countIn = (g: OptionGroup, picked: string[]) => g.choices.filter((c) => picked.includes(c.id)).length;

export const choiceInput = (g: OptionGroup) => (g.max === 1 && g.min > 0 ? "radio" : "checkbox");

export function toggleChoice(picked: string[], g: OptionGroup, id: string) {
  if (picked.includes(id)) return g.max === 1 && g.min > 0 ? picked : picked.filter((x) => x !== id);
  if (g.max === 1) return [...picked.filter((x) => !g.choices.some((c) => c.id === x)), id];
  return countIn(g, picked) < g.max ? [...picked, id] : picked;
}
