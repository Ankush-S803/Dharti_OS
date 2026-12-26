// One map component for the whole app. Free map tiles, no key. If tiles fail, the pins still show.
import * as maplibregl from 'maplibre-gl'
import type { Map as GLMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef } from 'react'
import { useDark } from '@/lib/theme'
import { tr } from '@/lib/tr'

maplibregl.setWorkerUrl(workerUrl)

export type Pin = { id: string | number; lat: number; lng: number; size?: number; color?: string; label?: string; popup?: string; text?: string; onClick?: () => void }
export type Line = { id: string; color: string; points: [number, number][] }       // lng, lat
const STYLE = (dark: boolean) => `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'liberty'}`
const plain = (dark: boolean) => ({ version: 8 as const, sources: {}, layers: [{ id: 'bg', type: 'background' as const, paint: { 'background-color': dark ? '#16211a' : '#e3ebde' } }] })
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const popupHtml = (title: string, rows: string[]) => `<strong>${esc(title)}</strong>${rows.map((r) => `<div>${esc(r)}</div>`).join('')}`

export function MapView({ pins = [], lines = [], shapes, className = 'h-96', zoom = 9.4, center = [75.8, 22.64], fit = false, scrollZoom = true, onClick }: {
  pins?: Pin[]; lines?: Line[]; shapes?: GeoJSON.FeatureCollection; className?: string; zoom?: number; center?: [number, number]; fit?: boolean; scrollZoom?: boolean; onClick?: (lng: number, lat: number) => void
}) {
  const box = useRef<HTMLDivElement>(null), map = useRef<GLMap>(null), click = useRef(onClick), dark = useDark(), first = useRef(dark), styled = useRef(false)
  const live = useRef({ lines, shapes })
  live.current = { lines, shapes }
  click.current = onClick

  const draw = () => {
    const m = map.current
    if (!m?.isStyleLoaded()) return
    const data: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [...live.current.lines.map((l) => ({ type: 'Feature' as const, properties: { color: l.color }, geometry: { type: 'LineString' as const, coordinates: l.points } })), ...(live.current.shapes?.features ?? [])],
    }
    const src = m.getSource('ours') as maplibregl.GeoJSONSource | undefined
    if (src) { src.setData(data); return }
    m.addSource('ours', { type: 'geojson', data })
    m.addLayer({ id: 'ours-fill', type: 'fill', source: 'ours', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#e0a100', 'fill-opacity': 0.35 } })
    m.addLayer({ id: 'ours-line', type: 'line', source: 'ours', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['coalesce', ['get', 'color'], '#e0a100'], 'line-width': 3.5, 'line-opacity': 0.9 } })
  }

  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current!, style: STYLE(first.current), center, zoom, attributionControl: { compact: true }, scrollZoom, cooperativeGestures: false })
    map.current = m
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('styledata', draw)
    m.on('idle', draw)
    m.on('click', (e) => click.current?.(e.lngLat.lng, e.lngLat.lat))
    m.on('style.load', () => { styled.current = true; draw() })
    m.on('error', () => { if (!styled.current) { styled.current = true; m.setStyle(plain(document.documentElement.classList.contains('dark'))) } })      // no internet: plain ground, pins still work
    return () => { m.remove(); map.current = null }
  }, [])

  useEffect(() => {
    if (dark !== first.current) { first.current = dark; styled.current = false; map.current?.setStyle(STYLE(dark)) }
  }, [dark])
  useEffect(draw, [lines, shapes])
  useEffect(() => {
    const m = map.current!
    const made = pins.map((p) => {
      const el = document.createElement(p.popup || p.onClick ? 'button' : 'div')
      const s = p.size ?? 14
      el.style.cssText = `width:${s}px;height:${s}px;border-radius:99px;background:${p.color ?? 'var(--brand)'};border:2px solid #fff;box-shadow:0 2px 8px rgb(0 0 0/.35);color:#fff;font:700 12px var(--font-sans);display:grid;place-items:center`
      if (p.text) el.textContent = p.text
      if (p.label) { el.title = p.label; el.setAttribute('aria-label', p.label) }
      if (p.onClick) el.addEventListener('click', (e) => { e.stopPropagation(); p.onClick!() })
      const k = new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat])
      if (p.popup) k.setPopup(new maplibregl.Popup({ offset: s / 2 + 4, closeButton: false }).setHTML(p.popup))
      return k.addTo(m)
    })
    if (fit && pins.length) {
      const b = new maplibregl.LngLatBounds()
      pins.forEach((p) => b.extend([p.lng, p.lat]))
      m.fitBounds(b, { padding: 60, maxZoom: 13, duration: 600 })
    }
    return () => made.forEach((k) => k.remove())
  }, [pins])
  return <div ref={box} className={`overflow-hidden rounded-2xl ${className}`} role="region" aria-label={tr('Map')} />
}
