import { describe, expect, it } from 'vitest'
import { type AndroidElement, findTarget, parseDevices, parseTree, toKeystrokes, toTypeable, unnamed } from '@/server/android'

const element = (values: Partial<AndroidElement>): AndroidElement => ({
  role: 'button', label: 'Perfil', value: null, frame: { x: 0, y: 0, w: 10, h: 10 }, enabled: true, selected: false, focused: false, ...values,
})

describe('leitura da tela do Android', () => {
  const node = (attributes: string): string => `<hierarchy><node ${attributes}></node></hierarchy>`

  it('converte pixels em pontos e prefere a descrição ao texto', () => {
    const xml = node('text="9" class="android.widget.Button" content-desc="Curtir vídeo. 9 curtidas" clickable="true" selected="true" bounds="[100,200][300,260]"')
    expect(parseTree(xml, 2)).toEqual([element({ label: 'Curtir vídeo. 9 curtidas', selected: true, frame: { x: 50, y: 100, w: 100, h: 30 } })])
  })

  it('decodifica o texto e tira os caracteres invisíveis', () => {
    const [text] = parseTree(node('text="@bia.casa&#65532; &amp; &quot;lar&quot;" class="android.widget.TextView" bounds="[0,0][9,9]"'), 1)
    expect(text).toMatchObject({ role: 'text', label: '@bia.casa & "lar"' })
  })

  it('separa o campo de digitar do texto colado sobre o vídeo', () => {
    const field = (clickable: boolean): string => node(`text="Oi" class="android.widget.EditText" clickable="${clickable}" bounds="[0,0][9,9]"`)
    expect(parseTree(field(true), 1)[0]).toMatchObject({ role: 'text_field', value: 'Oi' })
    expect(parseTree(field(false), 1)[0]).toMatchObject({ role: 'text', value: null })
  })

  it('identifica o botão sem nome e ignora o que não aparece', () => {
    expect(parseTree(node('content-desc="@2131823553" class="android.widget.Button" bounds="[0,0][9,9]"'), 1)[0]?.label).toBe(unnamed)
    expect(parseTree(node('content-desc="Fechar" class="android.widget.Button" bounds="[0,0][0,0]"'), 1)).toEqual([])
    expect(parseTree(node('class="android.view.View" clickable="true" bounds="[0,0][9,9]"'), 1)).toEqual([])
  })
})

describe('alvo do toque', () => {
  it('trata o botão e o texto dentro dele como um só', () => {
    const button = element({ frame: { x: 0, y: 0, w: 50, h: 50 } })
    expect(findTarget([element({ role: 'text', frame: { x: 5, y: 5, w: 10, h: 10 } }), button], 'Perfil')).toBe(button)
  })
  it('recusa nomes repetidos em lugares diferentes', () => {
    expect(() => findTarget([element({}), element({ frame: { x: 90, y: 90, w: 10, h: 10 } })], 'Perfil')).toThrow('mais de um')
  })
  it('entende os seletores do iph e ignora controles desativados', () => {
    const like = element({ label: 'Curtir vídeo. 9 curtidas' })
    expect(findTarget([like], 'role=button label~="Curtir vídeo"')).toBe(like)
    expect(() => findTarget([like], 'role=button label="Curtir vídeo"')).toThrow('não está mais')
    expect(() => findTarget([element({ enabled: false })], 'Perfil')).toThrow('não está mais')
  })
})

describe('digitação', () => {
  it('põe o acento antes da letra, como no teclado', () => {
    expect(toKeystrokes('avó, coração')).toBe('av\u0301o, coraç\u0303ao')
  })
  it('troca a pontuação que não existe no teclado sem mexer nos acentos', () => {
    expect(toTypeable('“Que ideia” boa… é—sério')).toBe('"Que ideia" boa... é-sério')
  })
  it('recusa emoji antes de digitar qualquer coisa', () => {
    expect(() => toTypeable('amei 😍')).toThrow('emojis')
  })
})

it('lê a lista de aparelhos do adb', () => {
  const output = 'List of devices attached\r\nABC123   device product:x model:moto_g device:x transport_id:2\r\nXYZ789   unauthorized transport_id:3\r\n\r\n'
  expect(parseDevices(output)).toEqual([
    { serial: 'ABC123', state: 'device', model: 'moto g' },
    { serial: 'XYZ789', state: 'unauthorized', model: 'XYZ789' },
  ])
})
