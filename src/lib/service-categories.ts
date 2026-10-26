export function groupServicesByCategory<T extends { category: string | null }>(services: T[]) {
  const groups = new Map<string, T[]>();
  for (const service of services) {
    const category = service.category?.trim() || "ทั่วไป";
    const group = groups.get(category);
    if (group) group.push(service);
    else groups.set(category, [service]);
  }
  return Array.from(groups, ([category, items]) => ({ category, services: items }));
}
