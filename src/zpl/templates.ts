import type { LabelPreset, ZplTemplate } from './types';

export const LABEL_PRESETS: LabelPreset[] = [
  {
    id: 'shipping-100x150',
    name: 'Envio / Transporte',
    dimensions: '100 × 150 mm (4 × 6 pol)',
    width: 100,
    height: 150,
    unit: 'mm',
    dpmm: 8,
  },
  {
    id: 'logistics-100x50',
    name: 'Logística Média',
    dimensions: '100 × 50 mm',
    width: 100,
    height: 50,
    unit: 'mm',
    dpmm: 8,
  },
  {
    id: 'retail-60x40',
    name: 'Produto / Varejo',
    dimensions: '60 × 40 mm',
    width: 60,
    height: 40,
    unit: 'mm',
    dpmm: 8,
  },
  {
    id: 'shelf-50x30',
    name: 'Gôndola / Estoque',
    dimensions: '50 × 30 mm',
    width: 50,
    height: 30,
    unit: 'mm',
    dpmm: 8,
  },
  {
    id: 'square-100x100',
    name: 'Caixa / Quadrada',
    dimensions: '100 × 100 mm',
    width: 100,
    height: 100,
    unit: 'mm',
    dpmm: 8,
  },
  {
    id: 'us-4x6',
    name: 'Padrão 4 × 6 pol',
    dimensions: '4 × 6 in (203 dpi)',
    width: 4,
    height: 6,
    unit: 'in',
    dpmm: 8,
  },
];

export const ZPL_TEMPLATES: ZplTemplate[] = [
  {
    id: 'shipping-br',
    name: 'Etiqueta de Envio (E-commerce)',
    category: 'Transporte',
    description: 'Etiqueta 100×150 mm com cabeçalho invertido, destinatário, NF-e, Code 128 e QR Code.',
    width: 100,
    height: 150,
    unit: 'mm',
    dpmm: 8,
    zpl: `^XA
^CI28
^PW800
^LL1200

^FX Moldura externa
^FO20,20^GB760,1160,3^FS

^FX Cabeçalho invertido com tipo de serviço
^FO20,20^GB760,110,110^FS
^FO44,44^FR^A0N,46,42^FDEXPRESSO PRIORITÁRIO^FS
^FO44,94^FR^A0N,24,22^FDCOLETA SP-04 · ROTA SUDESTE^FS
^FO600,40^FR^GB156,70,4^FS
^FO618,56^FR^A0N,40,38^FDSEDEX^FS

^FX Bloco Remetente e Dados Fiscais
^FO40,152^A0N,20,20^FDREMETENTE^FS
^FO40,178^A0N,26,24^FDATLAS LOGÍSTICA E DISTRIBUIÇÃO LTDA^FS
^FO40,210^A0N,22,20^FDAv. das Nações Unidas, 14200 - São Paulo / SP^FS
^FO40,238^A0N,22,20^FDCEP: 04794-000   CNPJ: 12.345.678/0001-90^FS

^FO20,278^GB760,2,2^FS

^FX Bloco Destinatário + QR Code
^FO40,298^A0N,22,22^FDDESTINATÁRIO^FS
^FO40,328^A0N,38,34^FDMARIANA OLIVEIRA COSTA^FS
^FO40,378^A0N,26,24^FB500,3,6,L,0^FDRua Visconde de Pirajá, 414 - Apto 802\\&Ipanema - Rio de Janeiro / RJ^FS
^FO40,468^A0N,36,34^FDCEP: 22410-002^FS

^FX QR Code de rastreio à direita
^FO576,304^BQN,2,5^FDQA,BR2026987451230-RJ-22410002^FS

^FO20,524^GB760,3,3^FS

^FX Grade de métricas do pacote
^FO40,544^A0N,20,20^FDNOTA FISCAL^FS
^FO40,570^A0N,30,28^FDNF-e 000.482.910^FS
^FO300,524^GB2,96,2^FS

^FO320,544^A0N,20,20^FDPESO BRUTO^FS
^FO320,570^A0N,30,28^FD1,450 kg^FS
^FO530,524^GB2,96,2^FS

^FO550,544^A0N,20,20^FDVOLUME^FS
^FO550,570^A0N,30,28^FD01 / 01^FS

^FO20,620^GB760,3,3^FS

^FX Código de barras principal (Code 128)
^FO40,644^A0N,22,22^FDCÓDIGO DE RASTREAMENTO^FS
^BY3,2.5,140
^FO85,680^BCN,140,Y,N,N^FD>;BR2026987451230^FS

^FO20,870^GB760,2,2^FS

^FX Código de triagem / Hub
^FO40,896^GB210,120,120^FS
^FO56,928^FR^A0N,62,56^FDRJ-02^FS

^FO274,900^A0N,24,22^FDESTAÇÃO DE ENTREGA^FS
^FO274,932^A0N,38,34^FDCDO ZONA SUL - BANCADA 14^FS
^FO274,980^A0N,22,20^FDPedido: #PED-904812   Emissão: 21/12/2026^FS

^FO20,1036^GB760,2,2^FS

^FX Código de barras secundário (CEP)
^BY3,2.5,78
^FO210,1058^BCN,78,Y,N,N^FD22410002^FS
^XZ`,
  },
  {
    id: 'retail-ean13',
    name: 'Etiqueta de Produto (EAN-13)',
    category: 'Varejo',
    description: 'Etiqueta compacta 60×40 mm com nome do item, SKU, preço em destaque e EAN-13.',
    width: 60,
    height: 40,
    unit: 'mm',
    dpmm: 8,
    zpl: `^XA
^CI28
^PW480
^LL320

^FO16,14^GB448,292,2^FS
^FO28,28^A0N,26,24^FB424,2,2,L,0^FDCAFÉ ESPECIAL TORRA MÉDIA 250G^FS
^FO28,88^A0N,20,18^FDSKU: CF-250-MD   LOTE: 26A09^FS
^FO28,116^GB424,2,2^FS

^FX Preço em destaque
^FO28,128^A0N,20,18^FDVAL. 12/2027^FS
^FO256,124^GB196,46,46^FS
^FO268,132^FR^A0N,34,30^FDR$ 38,90^FS

^FX Código de barras EAN-13
^BY3,2,90
^FO74,184^BEN,90,Y,N^FD7898357410022^FS
^XZ`,
  },
  {
    id: 'multi-pallet',
    name: 'Lote Multi-Etiqueta (2 páginas)',
    category: 'Logística',
    description: 'Demonstra duas etiquetas ^XA...^XZ no mesmo arquivo ZPL com DataMatrix e paginação.',
    width: 100,
    height: 50,
    unit: 'mm',
    dpmm: 8,
    zpl: `^XA
^CI28
^PW800
^LL400
^FO18,18^GB764,364,3^FS
^FO18,18^GB764,66,66^FS
^FO36,34^FR^A0N,36,34^FDCONTROLE DE ESTOQUE · VOLUME 1 DE 2^FS
^FO36,104^A0N,24,22^FDPRODUTO: COMPONENTE ÓPTICO XR-420^FS
^FO36,138^A0N,24,22^FDLOTE: L26-8841    VALIDADE: 08/2028^FS
^FO36,172^A0N,24,22^FDENDEREÇO: CORREDOR B · PRATELEIRA 04^FS
^BY2,2.5,95
^FO36,224^BCN,95,Y,N,N^FDL2688410001^FS
^FO600,114^BXN,7,200^FD(01)07891234567895(10)L268841(21)0001^FS
^FO594,322^A0N,20,18^FDDataMatrix GS1^FS
^XZ

^XA
^CI28
^PW800
^LL400
^FO18,18^GB764,364,3^FS
^FO18,18^GB764,66,66^FS
^FO36,34^FR^A0N,36,34^FDCONTROLE DE ESTOQUE · VOLUME 2 DE 2^FS
^FO36,104^A0N,24,22^FDPRODUTO: COMPONENTE ÓPTICO XR-420^FS
^FO36,138^A0N,24,22^FDLOTE: L26-8841    VALIDADE: 08/2028^FS
^FO36,172^A0N,24,22^FDENDEREÇO: CORREDOR B · PRATELEIRA 04^FS
^BY2,2.5,95
^FO36,224^BCN,95,Y,N,N^FDL2688410002^FS
^FO600,114^BXN,7,200^FD(01)07891234567895(10)L268841(21)0002^FS
^FO594,322^A0N,20,18^FDDataMatrix GS1^FS
^XZ`,
  },
  {
    id: 'lab-sample',
    name: 'Amostra Laboratorial (50×30 mm)',
    category: 'Saúde',
    description: 'Etiqueta de tubo/amostra com identificação de paciente, horário de coleta e Code 39.',
    width: 50,
    height: 30,
    unit: 'mm',
    dpmm: 8,
    zpl: `^XA
^CI28
^PW400
^LL240
^FO12,12^A0N,24,22^FDSILVA, CARLOS EDUARDO^FS
^FO12,42^A0N,18,16^FDREG: 0094812   NASC: 14/05/1984^FS
^FO12,68^GB376,2,2^FS
^FO12,78^A0N,18,16^FDHEMOGRAMA / SORO   21/12 08:15^FS
^BY2,2.5,72
^FO28,108^B3N,N,72,Y,N^FD9481204A^FS
^FO310,12^BQN,2,3^FDMA,LAB-9481204A^FS
^XZ`,
  },
];

export interface ZplReferenceItem {
  command: string;
  title: string;
  syntax: string;
  description: string;
  snippet: string;
}

export const ZPL_REFERENCE_ITEMS: ZplReferenceItem[] = [
  {
    command: '^XA ... ^XZ',
    title: 'Início e Fim da Etiqueta',
    syntax: '^XA ... ^XZ',
    description: 'Delimita cada etiqueta no fluxo ZPL. Vários blocos criam múltiplas páginas.',
    snippet: '^XA\n^FO40,40^A0N,36,36^FDNova Etiqueta^FS\n^XZ',
  },
  {
    command: '^FO',
    title: 'Origem do Campo (Field Origin)',
    syntax: '^FOx,y',
    description: 'Define a posição superior esquerda (em dots) para texto, gráficos ou código de barras.',
    snippet: '^FO40,80^A0N,30,30^FDTexto posicionado^FS',
  },
  {
    command: '^A0',
    title: 'Fonte Escalável Padrão',
    syntax: '^A0o,h,w',
    description: 'Fonte sans-serif padrão Zebra. Orientação (N/R/I/B), altura (h) e largura (w) em dots.',
    snippet: '^FO40,120^A0N,42,36^FDTítulo em Destaque^FS',
  },
  {
    command: '^FB',
    title: 'Bloco de Texto com Quebra e Alinhamento',
    syntax: '^FBwidth,maxLines,spacing,just,indent',
    description: 'Quebra linhas automaticamente na largura informada com alinhamento L, C, R ou J. Use \\& para quebra manual.',
    snippet: '^FO40,170^A0N,26,24^FB420,3,4,C,0^FDTexto centralizado com quebra automática de linha^FS',
  },
  {
    command: '^GB',
    title: 'Retângulo, Linha ou Caixa Preenchida',
    syntax: '^GBw,h,thickness,color,rounding',
    description: 'Desenha linhas horizontais/verticais, bordas ou blocos sólidos (quando thickness >= menor lado).',
    snippet: '^FO40,240^GB400,60,3,B,2^FS',
  },
  {
    command: '^FR',
    title: 'Inversão de Campo (Field Reverse)',
    syntax: '^FR',
    description: 'Inverte preto/branco sobre o fundo. Ideal para texto branco sobre retângulo preto.',
    snippet: '^FO40,320^GB320,56,56^FS\n^FO60,334^FR^A0N,30,28^FDTARJA INVERTIDA^FS',
  },
  {
    command: '^BC',
    title: 'Código de Barras Code 128',
    syntax: '^BCo,h,printText,above,check,mode',
    description: 'Padrão logístico mais usado. Combine com ^BY para ajustar espessura das barras.',
    snippet: '^BY3,2.5,100\n^FO40,400^BCN,100,Y,N,N^FD123456789012^FS',
  },
  {
    command: '^BQ',
    title: 'QR Code',
    syntax: '^BQo,model,magnification',
    description: 'Gera QR Code escalável (magnification de 1 a 10). Use prefixo QA, ou MA, no ^FD.',
    snippet: '^FO40,530^BQN,2,5^FDQA,https://exemplo.com.br/rastreio^FS',
  },
  {
    command: '^BE',
    title: 'Código de Barras EAN-13',
    syntax: '^BEo,h,printText,above',
    description: 'Código comercial de 13 dígitos para produtos de varejo.',
    snippet: '^BY3,2,90\n^FO40,530^BEN,90,Y,N^FD7898357410022^FS',
  },
  {
    command: '^BX',
    title: 'DataMatrix (ECC 200)',
    syntax: '^BXo,h,quality',
    description: 'Código 2D compacto muito usado em indústria, logística GS1 e saúde.',
    snippet: '^FO40,530^BXN,6,200^FD(01)07891234567895(10)LOTE01^FS',
  },
  {
    command: '^GC / ^GE',
    title: 'Círculo e Elipse',
    syntax: '^GCdiameter,thickness,color',
    description: 'Desenha círculos ou selos preenchidos/vazados diretamente em ZPL.',
    snippet: '^FO40,530^GC80,4,B^FS',
  },
];
