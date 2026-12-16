import { describeRightNow, describeWeather, WEATHER_STYLES, type DashboardWeather, type ForecastWeather, type RightNowWeather, type WeatherStyle } from '../weather';
import { WeatherGlyph } from '../weather-icons';
import { InvalidWidgetError, settingsObject, type WidgetKind } from './widget';

const corner = { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', marginLeft: 24, flexShrink: 0 } as const;

/** Forecast: icon and high/low large, then conditions, chance of rain and wind. */
function ForecastCorner({ weather }: { weather: ForecastWeather }) {
  const details = [weather.condition, weather.rain].filter(Boolean).join(' · ');
  return (
    <div style={corner}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        {weather.icon && <WeatherGlyph icon={weather.icon} size={52} />}
        <div style={{ display: 'flex', alignItems: 'baseline', marginLeft: weather.icon ? 12 : 0 }}>
          <strong style={{ fontSize: 46, lineHeight: 1 }}>{weather.high}</strong>
          <span style={{ fontSize: 28, marginLeft: 8 }}> / {weather.low}</span>
        </div>
      </div>
      {details && <div style={{ display: 'flex', fontSize: 22, marginTop: 6 }}>{details}</div>}
      {weather.wind && <div style={{ display: 'flex', fontSize: 22, marginTop: 2 }}>{weather.wind}</div>}
    </div>
  );
}

/** Right now: icon and the temperature large, feels-like beside it, then the day's high and chance of rain. */
function RightNowCorner({ weather }: { weather: RightNowWeather }) {
  return (
    <div style={corner}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        {weather.icon && <WeatherGlyph icon={weather.icon} size={52} />}
        <div style={{ display: 'flex', alignItems: 'baseline', marginLeft: weather.icon ? 12 : 0 }}>
          <strong style={{ fontSize: 46, lineHeight: 1 }}>{weather.now}</strong>
          {weather.feelsLike && <span style={{ fontSize: 24, marginLeft: 10 }}> Feels {weather.feelsLike}</span>}
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 22, marginTop: 6 }}>{[weather.high, weather.rain].filter(Boolean).join(' · ')}</div>
    </div>
  );
}

/** The shown day's weather in its Weather Style; shows nothing without a place or a forecast for that day. */
export const weather: WidgetKind<{ weatherStyle: WeatherStyle }, DashboardWeather> = {
  label: 'Weather',
  defaultSettings: { weatherStyle: 'forecast' },
  check(settings) {
    const { weatherStyle = 'forecast' } = settingsObject(settings);
    const style = WEATHER_STYLES.find((s) => s === weatherStyle);
    if (!style) throw new InvalidWidgetError(`Unknown Weather Style: ${String(weatherStyle)}`);
    return { weatherStyle: style };
  },
  async load({ weatherStyle }, ctx) {
    const { household, day } = ctx;
    const days = await ctx.weather();
    const forecast = days?.find((d) => d.date === day.start.toISODate());
    if (!forecast) return null;
    const unit = household.temperatureUnit;
    const rightNow =
      weatherStyle === 'right-now'
        ? describeRightNow(forecast, days?.find((d) => d.date === day.now.toISODate()), day.now.hour, unit, day.tomorrow)
        : null;
    // Right now falls back to the Forecast when there's no reading for this hour, rather than a half-empty corner.
    return rightNow ?? describeWeather(forecast, unit);
  },
  height: (w) => (w.style === 'right-now' ? 90 : 120),
  render: (w) => (w.style === 'right-now' ? <RightNowCorner weather={w} /> : <ForecastCorner weather={w} />),
};
