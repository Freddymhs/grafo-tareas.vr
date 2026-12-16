import { describe, expect, it } from 'vitest'
import { ALTO_MEDIO, ALTURA_OJOS } from './layout'
import {
  ALTURA_DEL_MEDIDOR,
  DESPLAZAMIENTO_A_LA_IZQUIERDA,
  DISTANCIA_DEL_MEDIDOR,
  lugarDelMedidor,
  TAMANO_DEL_TEXTO_DEL_MEDIDOR,
} from './medidor'

const BORDE_DE_ABAJO_DE_LA_BANDA = ALTURA_OJOS - ALTO_MEDIO

describe('lugarDelMedidor', () => {
  it('queda debajo de la banda del grafo, sin importar la altura de la cabeza', () => {
    const alta = lugarDelMedidor({ x: 0, y: 1.9, z: 0 }, { x: 0, z: -1 })
    const baja = lugarDelMedidor({ x: 0, y: 0.9, z: 0 }, { x: 0, z: -1 })
    expect(alta.y).toBeLessThan(BORDE_DE_ABAJO_DE_LA_BANDA)
    expect(baja.y).toBe(alta.y)
    expect(alta.y).toBe(ALTURA_DEL_MEDIDOR)
  })

  it('está a la distancia fija de la cabeza en el suelo, mire hacia donde mire', () => {
    const cabeza = { x: 0.4, y: 1.3, z: -0.2 }
    ;[
      { x: 0, z: -1 },
      { x: 1, z: 0 },
      { x: -0.6, z: 0.8 },
    ].forEach((adelante) => {
      const { x, z } = lugarDelMedidor(cabeza, adelante)
      const sobreElSuelo = Math.hypot(x - cabeza.x, z - cabeza.z)
      expect(sobreElSuelo).toBeCloseTo(
        Math.hypot(DISTANCIA_DEL_MEDIDOR, DESPLAZAMIENTO_A_LA_IZQUIERDA),
        6,
      )
    })
  })

  it('sigue el giro de la cabeza: delante y un poco a la izquierda', () => {
    const mirandoAlFondo = lugarDelMedidor({ x: 0, y: 1.3, z: 0 }, { x: 0, z: -1 })
    expect(mirandoAlFondo.z).toBeCloseTo(-DISTANCIA_DEL_MEDIDOR, 6)
    expect(mirandoAlFondo.x).toBeCloseTo(-DESPLAZAMIENTO_A_LA_IZQUIERDA, 6)
    const mirandoALaDerecha = lugarDelMedidor({ x: 0, y: 1.3, z: 0 }, { x: 1, z: 0 })
    expect(mirandoALaDerecha.x).toBeCloseTo(DISTANCIA_DEL_MEDIDOR, 6)
    expect(mirandoALaDerecha.z).toBeCloseTo(-DESPLAZAMIENTO_A_LA_IZQUIERDA, 6)
  })

  it('solo cuenta el giro: la inclinación de la mirada no lo mueve', () => {
    const recto = lugarDelMedidor({ x: 0, y: 1.3, z: 0 }, { x: 0, z: -1 })
    const inclinado = lugarDelMedidor({ x: 0, y: 1.3, z: 0 }, { x: 0, z: -0.3 })
    expect(inclinado).toEqual(recto)
  })

  it('si mira justo arriba o abajo, no se descontrola: queda delante, hacia el fondo', () => {
    const lugar = lugarDelMedidor({ x: 0, y: 1.3, z: 0 }, { x: 0, z: 0 })
    expect(lugar.z).toBeCloseTo(-DISTANCIA_DEL_MEDIDOR, 6)
    expect(Number.isFinite(lugar.x)).toBe(true)
  })
})

describe('TAMANO_DEL_TEXTO_DEL_MEDIDOR', () => {
  it('se ve del mismo alto que la letra de 2,5 cm a 0,8 m', () => {
    expect(TAMANO_DEL_TEXTO_DEL_MEDIDOR / DISTANCIA_DEL_MEDIDOR).toBeCloseTo(0.025 / 0.8, 9)
  })
})
