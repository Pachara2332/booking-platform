export function getShopSetupReadiness({
  hasShopContact,
  openingDayCount,
  activeServiceIds,
  activeStaffIds,
  assignments,
}: {
  hasShopContact: boolean;
  openingDayCount: number;
  activeServiceIds: string[];
  activeStaffIds: string[];
  assignments: { serviceId: string; staffId: string }[];
}) {
  const activeServices = new Set(activeServiceIds);
  const activeStaff = new Set(activeStaffIds);
  const assignedServices = new Set(
    assignments
      .filter((assignment) => activeServices.has(assignment.serviceId) && activeStaff.has(assignment.staffId))
      .map((assignment) => assignment.serviceId),
  );
  const unassignedServiceCount = activeServiceIds.filter((serviceId) => !assignedServices.has(serviceId)).length;
  const hasOpeningHours = openingDayCount > 0;
  const hasActiveServices = activeServiceIds.length > 0;
  const hasActiveStaff = activeStaffIds.length > 0;
  const servicesAssigned = hasActiveServices && unassignedServiceCount === 0;

  return {
    hasShopContact,
    hasOpeningHours,
    hasActiveServices,
    hasActiveStaff,
    servicesAssigned,
    ready: hasShopContact && hasOpeningHours && hasActiveServices && hasActiveStaff && servicesAssigned,
    unassignedServiceCount,
  };
}
