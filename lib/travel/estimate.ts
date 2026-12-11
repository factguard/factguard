// 이동시간 추정. 순수 함수. 기준값은 lib/engine/config.ts에서만 가져온다.
import { DETOUR, TRANSIT_KMH, TRANSIT_OVERHEAD_MIN, WALK_KMH, WALK_LIMIT_KM } from "@/lib/engine/config";
import type { LatLng, TravelFn } from "@/lib/types";

type Walking = keyof typeof WALK_LIMIT_KM;

const EARTH_RADIUS_KM = 6371;
const MIN_PER_HOUR = 60;

// 직선거리(km)에 우회 계수를 곱해 도보 또는 대중교통 시간(분, 올림)을 낸다.
// 도보 상한과 같으면 도보로 본다.
export function estimateByDistance(km: number, walking: Walking = "normal"): { min: number; mode: "walk" | "transit" } {
  const routeKm = km * DETOUR;
  if (km <= WALK_LIMIT_KM[walking]) {
    return { min: Math.ceil((routeKm / WALK_KMH) * MIN_PER_HOUR), mode: "walk" };
  }
  return { min: Math.ceil(TRANSIT_OVERHEAD_MIN + (routeKm / TRANSIT_KMH) * MIN_PER_HOUR), mode: "transit" };
}

// 두 좌표 사이 대원 거리(km)
export function haversineKm(a: LatLng, b: LatLng): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export const estimateTravel: TravelFn = (a, b, walking) => {
  if (!a || !b) return { min: null };
  return estimateByDistance(haversineKm(a, b), walking);
};
