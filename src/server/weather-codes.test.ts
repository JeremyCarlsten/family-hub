import { describe, expect, it } from 'vitest';
import { daytimeCode } from './weather-codes';

// WMO codes by hour, midnight first, as Open-Meteo reports them.
const CLEAR = 0, PARTLY = 2, CLOUDY = 3, FOG = 45, DRIZZLE = 53, RAIN = 63, SHOWERS = 80, THUNDER = 95;

describe('the condition shown for a day', () => {
  it('ignores a few foggy hours overnight on an otherwise clear day', () => {
    // A real day: fog 1–2 AM, then clear to partly cloudy, clouding over late.
    const hours = [0, 45, 45, 0, 0, 2, 2, 0, 0, 1, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 3];
    expect(daytimeCode(hours)).toBe(CLEAR);
  });

  it('calls out rain if any falls during waking hours, even briefly', () => {
    const hours = Array(24).fill(CLOUDY);
    hours[15] = SHOWERS;
    expect(daytimeCode(hours)).toBe(SHOWERS);
  });

  it('picks the most severe of the wet hours', () => {
    const hours = Array(24).fill(PARTLY);
    hours[9] = DRIZZLE;
    hours[14] = RAIN;
    hours[17] = THUNDER;
    expect(daytimeCode(hours)).toBe(THUNDER);
  });

  it('does not call a day rainy for rain that falls only overnight', () => {
    const hours = Array(24).fill(CLOUDY);
    hours[2] = RAIN;
    hours[23] = RAIN;
    expect(daytimeCode(hours)).toBe(CLOUDY);
  });

  it('says fog when fog lasts through most of the day', () => {
    const hours = Array(24).fill(FOG);
    hours[15] = CLOUDY;
    expect(daytimeCode(hours)).toBe(FOG);
  });

  it('leans cloudier when two conditions cover the day equally', () => {
    const hours = Array(24).fill(CLEAR);
    for (let h = 14; h < 21; h++) hours[h] = PARTLY; // 7 clear daytime hours, 7 partly cloudy
    expect(daytimeCode(hours)).toBe(PARTLY);
  });

  it('has no answer without hourly codes, so the daily code is used', () => {
    expect(daytimeCode([])).toBeNull();
    expect(daytimeCode(Array(24).fill(null))).toBeNull();
  });
});
