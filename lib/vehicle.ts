/** A car's battery sensor, as the Tesla integrations name it beside device_tracker.<car>_location. */
export function guessBattery(entity: string): string {
  const car = entity.match(/^device_tracker\.(.+)_location(_tracker)?$/)?.[1];
  return car ? `sensor.${car}_battery_level` : "";
}

/** The sensor beside it that says whether it is charging. */
export const chargingFor = (battery: string) => (battery.endsWith("_battery_level") ? battery.replace(/_battery_level$/, "_charging") : "");
