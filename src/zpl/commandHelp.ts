export interface CommandParamDoc {
  name: string;
  description: string;
  defaultValue?: string;
}

export interface ZplCommandDoc {
  code: string;
  signature: string;
  summary: string;
  params: CommandParamDoc[];
  commonExample: string;
  fullExample?: string;
  /** When true, everything after the command code is treated as a single parameter (e.g. ^FD, ^FX). */
  rawSingleParam?: boolean;
  /** Special parser mode for ^A{font}{orientation},{h},{w} */
  isScalableFont?: boolean;
}

export const ZPL_COMMAND_DOCS: Record<string, ZplCommandDoc> = {
  FO: {
    code: '^FO',
    signature: '^FO x, y, alignment',
    summary: 'Define a posição do canto superior esquerdo do campo atual.',
    params: [
      {
        name: 'x',
        description: 'Coordenada horizontal em dots (0 a 32.000).',
        defaultValue: '0',
      },
      {
        name: 'y',
        description: 'Coordenada vertical em dots (0 a 32.000).',
        defaultValue: '0',
      },
      {
        name: 'alignment',
        description:
          'Alinhamento da origem: 0 (esquerda), 1 (direita) ou 2 (automático conforme direção do texto).',
        defaultValue: 'definido em ^FW',
      },
    ],
    commonExample: '^FO50,50',
    fullExample: '^FO50,50,0',
  },
  FT: {
    code: '^FT',
    signature: '^FT x, y, alignment',
    summary: 'Posiciona o campo usando a linha de base (base esquerda) em vez do canto superior esquerdo.',
    params: [
      {
        name: 'x',
        description: 'Coordenada horizontal em dots (0 a 32.000).',
        defaultValue: '0',
      },
      {
        name: 'y',
        description: 'Coordenada vertical da linha de base em dots (0 a 32.000).',
        defaultValue: '0',
      },
      {
        name: 'alignment',
        description: 'Alinhamento: 0 (esquerda), 1 (direita) ou 2 (automático).',
        defaultValue: 'definido em ^FW',
      },
    ],
    commonExample: '^FT50,120',
    fullExample: '^FT50,120,0',
  },
  A: {
    code: '^A',
    signature: '^A f, o, h, w',
    summary: 'Seleciona uma fonte bitmap ou escalável (ex.: ^A0) e define orientação, altura e largura.',
    params: [
      {
        name: 'font (f)',
        description: 'Identificador da fonte (0 = fonte escalável padrão Zebra, A–Z ou 1–9).',
        defaultValue: '0',
      },
      {
        name: 'orientation (o)',
        description: 'Orientação: N (normal 0°), R (90°), I (180° invertida) ou B (270°).',
        defaultValue: 'definido em ^FW',
      },
      {
        name: 'height (h)',
        description: 'Altura do caractere em dots (10 a 32.000).',
        defaultValue: 'último ^CF',
      },
      {
        name: 'width (w)',
        description: 'Largura do caractere em dots (10 a 32.000). Omitir mantém proporção da altura.',
        defaultValue: 'proporcional a h',
      },
    ],
    commonExample: '^A0N,36,34',
    fullExample: '^A0R,48,40',
    isScalableFont: true,
  },
  CF: {
    code: '^CF',
    signature: '^CF f, h, w',
    summary: 'Define a fonte padrão para todos os campos seguintes que não especificarem ^A.',
    params: [
      {
        name: 'f',
        description: 'Identificador da fonte padrão (0, A–Z ou 1–9).',
        defaultValue: 'A',
      },
      {
        name: 'h',
        description: 'Altura padrão do caractere em dots.',
        defaultValue: '9',
      },
      {
        name: 'w',
        description: 'Largura padrão do caractere em dots.',
        defaultValue: '5',
      },
    ],
    commonExample: '^CF0,30',
    fullExample: '^CF0,30,28',
  },
  FB: {
    code: '^FB',
    signature: '^FB width, maxLines, lineSpacing, justification, hangingIndent',
    summary: 'Cria um bloco de texto com quebra automática de linha e alinhamento. Use \\& para quebra manual.',
    params: [
      {
        name: 'width',
        description: 'Largura máxima do bloco em dots.',
        defaultValue: '0',
      },
      {
        name: 'maxLines',
        description: 'Número máximo de linhas (1 a 9.999).',
        defaultValue: '1',
      },
      {
        name: 'lineSpacing',
        description: 'Espaçamento extra entre linhas em dots (pode ser negativo).',
        defaultValue: '0',
      },
      {
        name: 'justification',
        description: 'Alinhamento: L (esquerda), C (centralizado), R (direita) ou J (justificado).',
        defaultValue: 'L',
      },
      {
        name: 'hangingIndent',
        description: 'Recuo da segunda linha em diante, em dots.',
        defaultValue: '0',
      },
    ],
    commonExample: '^FB500,3,4,L,0',
    fullExample: '^FB500,3,4,C,20',
  },
  GB: {
    code: '^GB',
    signature: '^GB width, height, thickness, color, rounding',
    summary: 'Desenha retângulos, linhas ou blocos sólidos (quando thickness >= menor lado).',
    params: [
      {
        name: 'width',
        description: 'Largura da caixa em dots (1 a 32.000).',
        defaultValue: 'thickness',
      },
      {
        name: 'height',
        description: 'Altura da caixa em dots (1 a 32.000).',
        defaultValue: 'thickness',
      },
      {
        name: 'thickness',
        description: 'Espessura da borda em dots. Se >= menor lado, preenche o retângulo inteiro.',
        defaultValue: '1',
      },
      {
        name: 'color',
        description: 'Cor da linha/preenchimento: B (preto) ou W (branco).',
        defaultValue: 'B',
      },
      {
        name: 'rounding',
        description: 'Arredondamento dos cantos (0 = reto até 8 = mais arredondado).',
        defaultValue: '0',
      },
    ],
    commonExample: '^GB760,3,3',
    fullExample: '^GB300,120,4,B,2',
  },
  GC: {
    code: '^GC',
    signature: '^GC diameter, thickness, color',
    summary: 'Desenha um círculo vazado ou preenchido.',
    params: [
      {
        name: 'diameter',
        description: 'Diâmetro do círculo em dots (3 a 4.095).',
        defaultValue: '3',
      },
      {
        name: 'thickness',
        description: 'Espessura da borda em dots (2 a 4.095).',
        defaultValue: '1',
      },
      {
        name: 'color',
        description: 'Cor: B (preto) ou W (branco).',
        defaultValue: 'B',
      },
    ],
    commonExample: '^GC80,4,B',
  },
  GE: {
    code: '^GE',
    signature: '^GE width, height, thickness, color',
    summary: 'Desenha uma elipse (oval) vazada ou preenchida.',
    params: [
      { name: 'width', description: 'Largura da elipse em dots.', defaultValue: '3' },
      { name: 'height', description: 'Altura da elipse em dots.', defaultValue: '3' },
      { name: 'thickness', description: 'Espessura da borda em dots.', defaultValue: '1' },
      { name: 'color', description: 'Cor: B (preto) ou W (branco).', defaultValue: 'B' },
    ],
    commonExample: '^GE120,60,4,B',
  },
  GD: {
    code: '^GD',
    signature: '^GD width, height, thickness, color, orientation',
    summary: 'Desenha uma linha diagonal dentro de uma caixa delimitadora.',
    params: [
      { name: 'width', description: 'Largura em dots.', defaultValue: '3' },
      { name: 'height', description: 'Altura em dots.', defaultValue: '3' },
      { name: 'thickness', description: 'Espessura do traço em dots.', defaultValue: '1' },
      { name: 'color', description: 'Cor: B (preto) ou W (branco).', defaultValue: 'B' },
      {
        name: 'orientation',
        description: 'Direção: R (sobe da esq. p/ dir.) ou L (desce da esq. p/ dir.).',
        defaultValue: 'R',
      },
    ],
    commonExample: '^GD100,100,3,B,R',
  },
  BY: {
    code: '^BY',
    signature: '^BY moduleWidth, ratio, height',
    summary: 'Define espessura padrão das barras, proporção e altura para os próximos códigos de barras.',
    params: [
      {
        name: 'moduleWidth',
        description: 'Largura da barra mais fina (módulo) em dots (1 a 10).',
        defaultValue: '2',
      },
      {
        name: 'ratio',
        description: 'Proporção barra larga / estreita (2.0 a 3.0).',
        defaultValue: '3.0',
      },
      {
        name: 'height',
        description: 'Altura padrão do código de barras em dots.',
        defaultValue: '10',
      },
    ],
    commonExample: '^BY3,2.5,120',
  },
  BC: {
    code: '^BC',
    signature: '^BC o, h, printLine, printAbove, uccCheck, mode',
    summary: 'Gera um código de barras 1D Code 128 (padrão mais usado em logística e GS1-128).',
    params: [
      { name: 'o', description: 'Orientação: N (0°), R (90°), I (180°) ou B (270°).', defaultValue: 'definido em ^FW' },
      { name: 'h', description: 'Altura das barras em dots (1 a 32.000).', defaultValue: 'valor de ^BY' },
      { name: 'printLine', description: 'Exibir texto legível abaixo: Y (sim) ou N (não).', defaultValue: 'Y' },
      { name: 'printAbove', description: 'Exibir texto legível acima: Y ou N.', defaultValue: 'N' },
      { name: 'uccCheck', description: 'Dígito verificador UCC/EAN: Y ou N.', defaultValue: 'N' },
      { name: 'mode', description: 'Modo: N (nenhum), U (UCC), A (auto) ou D (UCC/EAN).', defaultValue: 'N' },
    ],
    commonExample: '^BCN,120,Y,N,N',
    fullExample: '^BCN,120,Y,N,N,A',
  },
  B3: {
    code: '^B3',
    signature: '^B3 o, checkDigit, h, printLine, printAbove',
    summary: 'Gera um código de barras 1D Code 39 (alfanumérico industrial).',
    params: [
      { name: 'o', description: 'Orientação: N, R, I ou B.', defaultValue: 'definido em ^FW' },
      { name: 'checkDigit', description: 'Dígito verificador Mod 43: Y ou N.', defaultValue: 'N' },
      { name: 'h', description: 'Altura das barras em dots.', defaultValue: 'valor de ^BY' },
      { name: 'printLine', description: 'Texto legível abaixo: Y ou N.', defaultValue: 'Y' },
      { name: 'printAbove', description: 'Texto legível acima: Y ou N.', defaultValue: 'N' },
    ],
    commonExample: '^B3N,N,80,Y,N',
  },
  BE: {
    code: '^BE',
    signature: '^BE o, h, printLine, printAbove',
    summary: 'Gera um código de barras EAN-13 (13 dígitos para varejo).',
    params: [
      { name: 'o', description: 'Orientação: N, R, I ou B.', defaultValue: 'definido em ^FW' },
      { name: 'h', description: 'Altura das barras em dots.', defaultValue: 'valor de ^BY' },
      { name: 'printLine', description: 'Texto legível abaixo: Y ou N.', defaultValue: 'Y' },
      { name: 'printAbove', description: 'Texto legível acima: Y ou N.', defaultValue: 'N' },
    ],
    commonExample: '^BEN,90,Y,N',
  },
  BQ: {
    code: '^BQ',
    signature: '^BQ o, model, magnification, errorCorrection, mask',
    summary: 'Gera um QR Code 2D escalável. No ^FD, use prefixo QA, ou MA,.',
    params: [
      { name: 'o', description: 'Orientação (sempre N para QR Code na Zebra).', defaultValue: 'N' },
      { name: 'model', description: 'Modelo: 1 (original) ou 2 (melhorado — recomendado).', defaultValue: '2' },
      { name: 'magnification', description: 'Tamanho de cada módulo em dots (1 a 10).', defaultValue: '1' },
      { name: 'errorCorrection', description: 'Correção de erro: H (30%), Q (25%), M (15%) ou L (7%).', defaultValue: 'Q' },
      { name: 'mask', description: 'Máscara de padrão (0 a 7).', defaultValue: '7' },
    ],
    commonExample: '^BQN,2,5',
    fullExample: '^BQN,2,5,Q,7',
  },
  BX: {
    code: '^BX',
    signature: '^BX o, h, quality, columns, rows, formatId, escape, aspectRatio',
    summary: 'Gera um código 2D Data Matrix (ECC 200), muito usado em GS1, indústria e saúde.',
    params: [
      { name: 'o', description: 'Orientação: N (0°), R (90°), I (180°) ou B (270°).', defaultValue: 'N' },
      { name: 'h', description: 'Altura/largura de cada célula (módulo) em dots (1 a 20).', defaultValue: '1' },
      { name: 'quality', description: 'Nível de correção de erro (use 200 para ECC 200 padrão).', defaultValue: '0' },
      { name: 'columns', description: 'Colunas da matriz (opcional — 0/vazio = automático).', defaultValue: 'auto' },
      { name: 'rows', description: 'Linhas da matriz (opcional — 0/vazio = automático).', defaultValue: 'auto' },
      { name: 'formatId', description: 'Identificador de formato dos dados (1 a 6).', defaultValue: '6' },
      { name: 'escape', description: 'Caractere de escape para sequências especiais.', defaultValue: '~' },
      { name: 'aspectRatio', description: 'Proporção: 1 (quadrado) ou 2 (retangular).', defaultValue: '1' },
    ],
    commonExample: '^BXN,6,200',
    fullExample: '^BXN,6,200,0,0,6,~,1',
  },
  BO: {
    code: '^BO',
    signature: '^BO o, magnification, extendedChannel, ecIndicator, menuSymbol, symbols, id',
    summary: 'Gera um código 2D Aztec.',
    params: [
      { name: 'o', description: 'Orientação: N, R, I ou B.', defaultValue: 'N' },
      { name: 'magnification', description: 'Tamanho do módulo em dots (1 a 10).', defaultValue: '2' },
      { name: 'extendedChannel', description: 'Suporte a ECI: Y ou N.', defaultValue: 'N' },
      { name: 'ecIndicator', description: 'Percentual de correção de erro (0 a 300).', defaultValue: '0' },
    ],
    commonExample: '^BON,4,N,0',
  },
  B7: {
    code: '^B7',
    signature: '^B7 o, h, security, columns, rows, truncate',
    summary: 'Gera um código 2D empilhado PDF417.',
    params: [
      { name: 'o', description: 'Orientação: N, R, I ou B.', defaultValue: 'N' },
      { name: 'h', description: 'Altura de cada linha de barras em dots.', defaultValue: 'valor de ^BY' },
      { name: 'security', description: 'Nível de correção de erro (0 a 8).', defaultValue: '0' },
      { name: 'columns', description: 'Colunas de dados (1 a 30).', defaultValue: 'auto' },
      { name: 'rows', description: 'Linhas (3 a 90).', defaultValue: 'auto' },
      { name: 'truncate', description: 'Truncar lado direito: Y ou N.', defaultValue: 'N' },
    ],
    commonExample: '^B7N,6,5,,8,N',
  },
  FD: {
    code: '^FD',
    signature: '^FD dados',
    summary: 'Define o conteúdo textual ou dados do código de barras do campo atual.',
    params: [
      {
        name: 'dados',
        description:
          'Texto ou valor codificado até o ^FS. Em ^FB use \\& para quebrar linha; em QR Code use QA, ou MA, no início.',
      },
    ],
    commonExample: '^FDCEP: 22410-002^FS',
    rawSingleParam: true,
  },
  FV: {
    code: '^FV',
    signature: '^FV dados',
    summary: 'Campo de dado variável usado junto com templates armazenados (^DF / ^XF).',
    params: [{ name: 'dados', description: 'Texto variável preenchido dinamicamente.' }],
    commonExample: '^FVLOTE-2026^FS',
    rawSingleParam: true,
  },
  FS: {
    code: '^FS',
    signature: '^FS',
    summary: 'Encerra a definição do campo atual (Field Separator).',
    params: [],
    commonExample: '^FO40,40^A0N,30,30^FDOlá^FS',
  },
  FR: {
    code: '^FR',
    signature: '^FR',
    summary: 'Inverte preto/branco sobre o fundo já impresso (ideal para texto branco em faixa preta).',
    params: [],
    commonExample: '^FO40,40^FR^A0N,30,30^FDTARJA^FS',
  },
  FX: {
    code: '^FX',
    signature: '^FX comentário',
    summary: 'Comentário ignorado pela impressora. Útil para documentar blocos da etiqueta.',
    params: [{ name: 'comentário', description: 'Anotação interna até o próximo comando ^ ou fim da linha.' }],
    commonExample: '^FX Bloco destinatário',
    rawSingleParam: true,
  },
  XA: {
    code: '^XA',
    signature: '^XA',
    summary: 'Inicia a definição de uma nova etiqueta ZPL.',
    params: [],
    commonExample: '^XA ... ^XZ',
  },
  XZ: {
    code: '^XZ',
    signature: '^XZ',
    summary: 'Finaliza a etiqueta atual e envia para impressão.',
    params: [],
    commonExample: '^XA ... ^XZ',
  },
  PW: {
    code: '^PW',
    signature: '^PW width',
    summary: 'Define a largura útil de impressão da etiqueta em dots.',
    params: [{ name: 'width', description: 'Largura da etiqueta em dots (ex.: 100 mm em 203 dpi = 800).' }],
    commonExample: '^PW800',
  },
  LL: {
    code: '^LL',
    signature: '^LL length',
    summary: 'Define o comprimento (altura) da etiqueta em dots.',
    params: [{ name: 'length', description: 'Altura da etiqueta em dots (ex.: 150 mm em 203 dpi = 1200).' }],
    commonExample: '^LL1200',
  },
  LH: {
    code: '^LH',
    signature: '^LH x, y',
    summary: 'Define o ponto de origem global (Label Home) somado a todos os ^FO/^FT.',
    params: [
      { name: 'x', description: 'Deslocamento horizontal global em dots.', defaultValue: '0' },
      { name: 'y', description: 'Deslocamento vertical global em dots.', defaultValue: '0' },
    ],
    commonExample: '^LH0,0',
  },
  CI: {
    code: '^CI',
    signature: '^CI charset',
    summary: 'Define a tabela de caracteres. Use ^CI28 para UTF-8 (acentos em português e ç).',
    params: [
      {
        name: 'charset',
        description: '28 = UTF-8 (recomendado para acentos); 27 = Zebra Code Page 1252; 0 = US.',
        defaultValue: '0',
      },
    ],
    commonExample: '^CI28',
  },
  PQ: {
    code: '^PQ',
    signature: '^PQ qty, pauseCut, replicates, overridePause, cutOnError',
    summary: 'Define quantas cópias da etiqueta serão impressas.',
    params: [
      { name: 'qty', description: 'Quantidade total de etiquetas a imprimir.', defaultValue: '1' },
      { name: 'pauseCut', description: 'Pausar/cortar a cada N etiquetas.', defaultValue: '0' },
      { name: 'replicates', description: 'Réplicas de cada número serial.', defaultValue: '0' },
      { name: 'overridePause', description: 'Ignorar pausa: Y ou N.', defaultValue: 'N' },
      { name: 'cutOnError', description: 'Cortar em erro: Y ou N.', defaultValue: 'N' },
    ],
    commonExample: '^PQ1',
    fullExample: '^PQ1,0,1,Y',
  },
  FW: {
    code: '^FW',
    signature: '^FW orientation, justification',
    summary: 'Define orientação e alinhamento padrão para os próximos campos.',
    params: [
      { name: 'orientation', description: 'N (0°), R (90°), I (180°) ou B (270°).', defaultValue: 'N' },
      { name: 'justification', description: '0 (esquerda), 1 (direita) ou 2 (automático).', defaultValue: '0' },
    ],
    commonExample: '^FWN,0',
  },
  PO: {
    code: '^PO',
    signature: '^PO orientation',
    summary: 'Inverte toda a etiqueta em 180°.',
    params: [{ name: 'orientation', description: 'N (normal) ou I (invertida 180°).', defaultValue: 'N' }],
    commonExample: '^PON',
  },
  GFA: {
    code: '^GFA',
    signature: '^GFA format, binaryBytes, totalBytes, bytesPerRow, data',
    summary: 'Desenha uma imagem gráfica monocromática (1-bit) embutida no código ZPL.',
    params: [
      { name: 'format', description: 'A = ASCII hexadecimal (mais comum), B = binário, C = comprimido.' },
      { name: 'binaryBytes', description: 'Quantidade de bytes binários da imagem.' },
      { name: 'totalBytes', description: 'Total de bytes da área gráfica.' },
      { name: 'bytesPerRow', description: 'Bytes por linha horizontal (largura em dots / 8).' },
      { name: 'data', description: 'Dados hexadecimais/comprimidos da imagem.' },
    ],
    commonExample: '^GFA,100,100,10,...',
  },
  DF: {
    code: '^DF',
    signature: '^DF device:name.ZPL',
    summary: 'Salva o layout da etiqueta na memória da impressora para reuso rápido com ^XF.',
    params: [{ name: 'device:name.ZPL', description: 'Unidade (R: = RAM, E: = Flash) e nome do arquivo.' }],
    commonExample: '^DFR:SSF0.ZPL',
    rawSingleParam: true,
  },
  XF: {
    code: '^XF',
    signature: '^XF device:name.ZPL',
    summary: 'Carrega um formato salvo previamente na impressora com ^DF.',
    params: [{ name: 'device:name.ZPL', description: 'Unidade e nome do template salvo.' }],
    commonExample: '^XFR:SSF0.ZPL',
    rawSingleParam: true,
  },
  PR: {
    code: '^PR',
    signature: '^PR printSpeed, slewSpeed, backfeedSpeed',
    summary: 'Controla velocidade de impressão, avanço e retrocesso (em polegadas/seg).',
    params: [
      { name: 'printSpeed', description: 'Velocidade de impressão (2 a 14 ips conforme modelo).' },
      { name: 'slewSpeed', description: 'Velocidade de avanço sem impressão.' },
      { name: 'backfeedSpeed', description: 'Velocidade de retrocesso.' },
    ],
    commonExample: '^PR6,6,6',
  },
};

export interface InspectedParam {
  name: string;
  description: string;
  defaultValue?: string;
  value: string | null;
  active: boolean;
}

export interface InspectedCommand {
  code: string;
  rawText: string;
  start: number;
  end: number;
  doc: ZplCommandDoc;
  params: InspectedParam[];
  activeParamIndex: number;
}

export interface LineInspectionResult {
  commands: InspectedCommand[];
  activeIndex: number;
}

function parseCommandToken(
  token: string,
  lineOffset: number,
  cursorInLine: number
): InspectedCommand | null {
  if (token.length < 2 || (token[0] !== '^' && token[0] !== '~')) return null;

  const upper = token.toUpperCase();
  // Try 3-letter command (e.g. ^GFA) first
  let doc: ZplCommandDoc | undefined;
  let codeLen = 3;
  let paramStartInToken = 3;

  const code3 = upper.slice(1, 4);
  if (ZPL_COMMAND_DOCS[code3]) {
    doc = ZPL_COMMAND_DOCS[code3];
    codeLen = 4;
    paramStartInToken = 4;
  } else if (upper[1] === 'A' && upper.length >= 2 && upper[2] !== '@') {
    doc = ZPL_COMMAND_DOCS.A;
    codeLen = 2;
    paramStartInToken = 2;
  } else {
    const code2 = upper.slice(1, 3);
    if (ZPL_COMMAND_DOCS[code2]) {
      doc = ZPL_COMMAND_DOCS[code2];
      codeLen = 3;
      paramStartInToken = 3;
    }
  }

  if (!doc) return null;

  const relCursor = cursorInLine - lineOffset;
  const rawParams = token.slice(paramStartInToken);
  const params: InspectedParam[] = [];
  let activeParamIndex = -1;

  if (doc.isScalableFont) {
    // ^A{font}{ori},{h},{w}
    const fontChar = rawParams[0] ?? '';
    const oriChar = rawParams[1] && rawParams[1] !== ',' ? rawParams[1] : '';
    const commaIdx = rawParams.indexOf(',');
    const rest = commaIdx !== -1 ? rawParams.slice(commaIdx + 1).split(',') : [];
    const values = [fontChar, oriChar, rest[0] ?? '', rest[1] ?? ''];

    if (relCursor >= 0) {
      if (relCursor <= 2) activeParamIndex = 0;
      else if (relCursor === 3) activeParamIndex = 1;
      else {
        const afterOri = token.slice(paramStartInToken);
        const commaBefore = afterOri.slice(0, Math.max(0, relCursor - paramStartInToken));
        const commas = (commaBefore.match(/,/g) || []).length;
        activeParamIndex = Math.min(doc.params.length - 1, commas + 1);
      }
    }

    doc.params.forEach((p, idx) => {
      const val = values[idx]?.trim();
      params.push({
        ...p,
        value: val ? val : null,
        active: idx === activeParamIndex,
      });
    });
  } else if (doc.rawSingleParam) {
    const val = rawParams.trim();
    activeParamIndex = relCursor >= paramStartInToken ? 0 : -1;
    doc.params.forEach((p, idx) => {
      params.push({
        ...p,
        value: idx === 0 && val ? val : null,
        active: idx === activeParamIndex,
      });
    });
  } else if (doc.params.length > 0) {
    // Special case: barcode commands with orientation attached immediately after code (^BCN,120,...)
    const isOrientationAttached =
      ['BC', 'B3', 'BE', 'BQ', 'BX', 'BO', 'B7', 'FW', 'PO'].includes(
        code3 === 'GFA' ? code3 : upper.slice(1, 3)
      ) &&
      rawParams.length > 0 &&
      /^[NRIB]/i.test(rawParams);

    const parsedParts: { value: string; start: number; end: number }[] = [];
    if (isOrientationAttached) {
      const oriVal = rawParams[0];
      parsedParts.push({ value: oriVal, start: paramStartInToken, end: paramStartInToken + 1 });
      const afterOri = rawParams.slice(1);
      let cursorOff = paramStartInToken + 1;
      if (afterOri.startsWith(',')) {
        const restParts = afterOri.slice(1).split(',');
        cursorOff += 1;
        for (const rp of restParts) {
          parsedParts.push({ value: rp, start: cursorOff, end: cursorOff + rp.length });
          cursorOff += rp.length + 1;
        }
      }
    } else {
      const split = rawParams.length > 0 ? rawParams.split(',') : [];
      let cursorOff = paramStartInToken;
      for (const part of split) {
        parsedParts.push({ value: part, start: cursorOff, end: cursorOff + part.length });
        cursorOff += part.length + 1;
      }
    }

    if (relCursor >= paramStartInToken) {
      const hitIdx = parsedParts.findIndex((pp) => relCursor >= pp.start && relCursor <= pp.end);
      activeParamIndex =
        hitIdx !== -1
          ? Math.min(hitIdx, doc.params.length - 1)
          : Math.max(0, Math.min(parsedParts.length - 1, doc.params.length - 1));
    }

    doc.params.forEach((p, idx) => {
      const val = parsedParts[idx]?.value.trim();
      params.push({
        ...p,
        value: val ? val : null,
        active: idx === activeParamIndex,
      });
    });
  }

  return {
    code: token.slice(0, codeLen).toUpperCase(),
    rawText: token,
    start: lineOffset,
    end: lineOffset + token.length,
    doc,
    params,
    activeParamIndex,
  };
}

/**
 * Inspects the ZPL line at the given character offset in the document
 * and returns all recognized commands plus which command/parameter the caret is on.
 */
export function inspectZplLineAtOffset(
  source: string,
  offset: number
): LineInspectionResult | null {
  if (!source) return null;
  const clamped = Math.max(0, Math.min(source.length, offset));
  const lineStart = source.lastIndexOf('\n', clamped - 1) + 1;
  const rawLineEnd = source.indexOf('\n', clamped);
  const lineEnd = rawLineEnd === -1 ? source.length : rawLineEnd;
  const line = source.slice(lineStart, lineEnd);
  if (!line.trim()) return null;

  const cursorInLine = clamped - lineStart;
  const commands: InspectedCommand[] = [];

  // Split line into ^... or ~... command segments
  const cmdRegex = /[\^~][^^~\r\n]*/g;
  let m: RegExpExecArray | null;
  while ((m = cmdRegex.exec(line)) !== null) {
    const token = m[0];
    const parsed = parseCommandToken(token, m.index, cursorInLine);
    if (parsed) {
      commands.push(parsed);
    }
  }

  if (commands.length === 0) return null;

  let activeIndex = commands.findIndex(
    (c) => cursorInLine >= c.start && cursorInLine <= c.end
  );
  if (activeIndex === -1) activeIndex = 0;

  return { commands, activeIndex };
}
