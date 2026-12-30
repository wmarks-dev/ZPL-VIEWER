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
    id: 'wms-100x70',
    name: 'Recebimento / Quarentena',
    dimensions: '100 × 70 mm',
    width: 100,
    height: 70,
    unit: 'mm',
    dpmm: 8,
  },
  {
    id: 'logistics-100x50',
    name: 'Logística / Picking',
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
    id: 'wms-volume-vars',
    name: 'WMS · Expedição / Volume com Variáveis {{...}}',
    category: 'WMS',
    description: 'Modelo pronto para testar o Simulador de Variáveis WMS (nome longo, endereço, NF-e, volume 1/N e rastreio).',
    width: 100,
    height: 150,
    unit: 'mm',
    dpmm: 8,
    zpl: `^XA
^CI28
^PW800
^LL1200

^FX Moldura com margem segura de 3 mm (24 dots)
^FO24,24^GB752,1152,3^FS

^FX Cabeçalho de expedição
^FO24,24^GB752,96,96^FS
^FO44,44^FR^A0N,40,36^FD{{TRANSPORTADORA}}^FS
^FO44,90^FR^A0N,22,20^FDROTA: {{ROTA}}   EMISSÃO: {{DATA}}^FS

^FX Destinatário (teste o modo Pior Caso para validar quebra ^FB)
^FO44,142^A0N,20,18^FDDESTINATÁRIO^FS
^FO44,168^A0N,34,30^FB712,2,4,L,0^FD{{DESTINATARIO}}^FS
^FO44,248^A0N,24,22^FB712,3,4,L,0^FD{{ENDERECO}}^FS
^FO44,344^A0N,34,32^FDCEP: {{CEP}}^FS

^FO24,394^GB752,3,3^FS

^FX Bloco fiscal e separação WMS
^FO44,414^A0N,20,18^FDPEDIDO WMS^FS
^FO44,440^A0N,30,28^FD{{PEDIDO}}^FS
^FO396,394^GB2,96,2^FS

^FO416,414^A0N,20,18^FDNOTA FISCAL^FS
^FO416,440^A0N,30,28^FDNF-e {{NFE}}^FS

^FO24,490^GB752,3,3^FS

^FX Volume e Peso em destaque
^FO44,510^A0N,20,18^FDVOLUME^FS
^FO44,538^A0N,54,48^FD{{VOLUME}}^FS
^FO300,490^GB2,120,2^FS

^FO320,510^A0N,20,18^FDPESO BRUTO^FS
^FO320,544^A0N,42,38^FD{{PESO}}^FS
^FO560,490^GB2,120,2^FS

^FO580,510^A0N,20,18^FDSKU PRINCIPAL^FS
^FO580,544^A0N,26,24^FB180,2,2,L,0^FD{{SKU}}^FS

^FO24,610^GB752,3,3^FS

^FX Código de barras Code 128 do volume
^FO44,634^A0N,22,20^FDETIQUETA DE RASTREAMENTO / VOLUME^FS
^BY3,2.5,140
^FO84,672^BCN,140,Y,N,N^FD{{RASTREIO}}^FS

^FO24,864^GB752,2,2^FS

^FX Conferência por QR Code e lote
^FO44,892^A0N,20,18^FDLOTE / CONTROLE^FS
^FO44,920^A0N,30,28^FD{{LOTE}}^FS
^FO44,964^A0N,20,18^FDVALIDADE: {{VALIDADE}}^FS
^FO44,996^A0N,20,18^FDCONFERIDO NA EXPEDIÇÃO WMS^FS
^FO590,884^BQN,2,5^FDQA,{{RASTREIO}}|{{PEDIDO}}|{{VOLUME}}^FS
^XZ`,
  },
  {
    id: 'wms-manhattan-velocity',
    name: 'WMS · Manhattan Active (Velocity + JSON)',
    category: 'WMS',
    description: 'Etiqueta LPN em Apache Velocity (#if, #set, DocumentTranslator, ^DF/^XF) preenchida pelo JSON na aba JSON.',
    width: 100,
    height: 150,
    unit: 'mm',
    dpmm: 8,
    zpl: `#if ( $!{payload.ItemDescription.length()} > 30 )
    #set ( $item_desc = $!{payload.ItemDescription.substring(0, 30)})
    #set ( $item_desc_2 = $!{payload.ItemDescription.substring(30)})
#else
    #set ( $item_desc = $!{payload.ItemDescription.substring(0, $!{payload.ItemDescription.length()})})
    #set ( $item_desc_2 = '')
#end
#if ( $!{payload.ItemId} == 'multi_sku' )
    #set ( $item_id = \${DocumentTranslator.getI18NValue('lpn_label.multi_sku')} )
#else
    #set ( $item_id = $!{payload.ItemId} )
#end
#if ( $!{payload.BatchNumber} == 'mixed' )
    #set ( $batch_number = \${DocumentTranslator.getI18NValue('lpn_label.mixed')} )
#else
    #set ( $batch_number = $!{payload.BatchNumber} )
#end
#if ( $!{payload.PurchaseOrderId} == 'multi_sku' )
    #set ( $purchase_order_id = \${DocumentTranslator.getI18NValue('lpn_label.multi_sku')} )
#else
    #set ( $purchase_order_id = $!{payload.PurchaseOrderId} )
#end
#if ( $!{payload.ManufacturingFacilityId} == 'mixed' )
    #set ( $manufacturing_facility_id = \${DocumentTranslator.getI18NValue('lpn_label.mixed')} )
#else
    #set ( $manufacturing_facility_id = $!{payload.ManufacturingFacilityId} )
#end
#if ($Engine == "Velocity")

^XA^SZ2^MCY~TA0~JSN^LT0^MFN,N^JZY^PW806^PR6,6,6^PMN^JMA^LH0,0^LRN^XZ
^XA^DFR:SSF0.ZPL
#if ( $!{payload.LpnId.length()} < 11 )
    ^BY5,0.0
#else
    ^BY3,0.0
#end
^FT0030,0262^BCN,0220,N,N,N,N
^FD>:$!{payload.LpnId}^FS
^FT0010,0350^GB0792,0000,0004^FS
^FT0010,0525^GB0792,0000,0004^FS
^FT0020,0030^A0N,28,38^FD\${DocumentTranslator.getI18NValue('lpn_label.lpn_id')}^FS
^FT0070,0327^A0N,48,65^FD$!{payload.LpnId}^FS
^FT0030,0492^A0N,20,26^FD\${DocumentTranslator.getI18NValue('lpn_label.purchase_order_id')}  $purchase_order_id^FS
^FT0032,0405^A0N,20,26^FD\${DocumentTranslator.getI18NValue('lpn_label.asn_id')} $!{payload.AsnId}^FS
^FT0450,0405^A0N,20,26^FD\${DocumentTranslator.getI18NValue('lpn_label.manufacturing_date')} $!{payload.ManufacturingDate}^FS
^FT0046,0588^A0N,28,38^FD\${DocumentTranslator.getI18NValue('lpn_label.item_id')} $item_id^FS
^FT0046,0744^A0N,28,38^FD\${DocumentTranslator.getI18NValue('lpn_label.quantity')} $!{payload.LpnQuantity}^FS
^FT0070,0910^A0N,50,50^FDDESTINO: $!{payload.DocGenAdditionalData.Lpn.DestinationLocationId}^FS
^FT0450,0492^A0N,20,26^FD\${DocumentTranslator.getI18NValue('lpn_label.expiry_date')} $!{payload.ExpiryDate}^FS
^FT0030,0451^A0N,20,26^FD\${DocumentTranslator.getI18NValue('lpn_label.vendor_id')} $!{payload.VendorId}^FS
^FT0046,0637^A0N,28,38^FD\${DocumentTranslator.getI18NValue('lpn_label.item_description')} $item_desc^FS
^FT0247,0679^A0N,28,38^FD$item_desc_2^FS
^FT0450,0451^A0N,20,26^FD\${DocumentTranslator.getI18NValue('lpn_label.manufacturing_facility_id')} $manufacturing_facility_id^FS
^FT0483,1206^ABN,11,7^FD$!{Version}/$!{DeviceType}/LPN_LABEL^FS
$!{payload.EpcZeb}
^XZ
^XA^XFR:SSF0.ZPL^PQ1,0,1,Y^XZ
^XA^IDR:SSF0.ZPL^XZ

#end`,
  },
  {
    id: 'wms-pallet-sscc',
    name: 'WMS · Palete / SSCC (GS1-128)',
    category: 'WMS',
    description: 'Etiqueta logística 100×150 mm padrão GS1 com GTIN (01), Lote (10), Validade (17), Qtde (37) e SSCC-18 (00).',
    width: 100,
    height: 150,
    unit: 'mm',
    dpmm: 8,
    zpl: `^XA
^CI28
^PW800
^LL1200

^FO24,24^GB752,1152,3^FS

^FX Cabeçalho do palete
^FO24,24^GB752,88,88^FS
^FO44,44^FR^A0N,44,40^FDIDENTIFICAÇÃO DE PALETE · GS1^FS
^FO630,48^FR^A0N,34,30^FDCD-SP01^FS

^FX Dados do item paletizado
^FO44,132^A0N,20,18^FDPRODUTO / DESCRIÇÃO^FS
^FO44,158^A0N,32,28^FB712,2,4,L,0^FDCONJUNTO SENSOR ÓPTICO INDUSTRIAL XR-420 (CX MASTER)^FS

^FO24,238^GB752,2,2^FS

^FX Grade técnica GS1
^FO44,254^A0N,20,18^FDGTIN-14 (01)^FS
^FO44,280^A0N,32,30^FD17898357410029^FS
^FO410,238^GB2,92,2^FS

^FO430,254^A0N,20,18^FDQUANTIDADE (37)^FS
^FO430,280^A0N,32,30^FD48 CAIXAS^FS

^FO24,330^GB752,2,2^FS

^FO44,346^A0N,20,18^FDLOTE (10)^FS
^FO44,372^A0N,32,30^FDL268841A^FS
^FO300,330^GB2,92,2^FS

^FO320,346^A0N,20,18^FDVALIDADE (17)^FS
^FO320,372^A0N,32,30^FD30/06/2028^FS
^FO560,330^GB2,92,2^FS

^FO580,346^A0N,20,18^FDPESO BRUTO^FS
^FO580,372^A0N,32,30^FD420 kg^FS

^FO24,422^GB752,3,3^FS

^FX Código GS1-128 Superior: GTIN + Quantidade
^FO44,442^A0N,22,20^FDGS1-128 · GTIN + QUANTIDADE^FS
^BY2,2.5,120
^FO64,478^BCN,120,Y,N,N^FD>;(01)17898357410029(37)48^FS

^FO24,644^GB752,2,2^FS

^FX Código GS1-128 Intermediário: Validade + Lote
^FO44,664^A0N,22,20^FDGS1-128 · VALIDADE + LOTE^FS
^BY2,2.5,120
^FO64,700^BCN,120,Y,N,N^FD>;(17)280630(10)L268841A^FS

^FO24,866^GB752,3,3^FS

^FX Código GS1-128 Principal: SSCC-18 (00)
^FO44,886^A0N,24,22^FDSSCC-18 · CÓDIGO SERIADO DO PALETE^FS
^BY3,2.5,160
^FO54,926^BCN,160,Y,N,N^FD>;(00)378912345600001238^FS
^XZ`,
  },
  {
    id: 'wms-picking-location',
    name: 'WMS · Endereço de Picking / Prateleira',
    category: 'WMS',
    description: 'Etiqueta 100×50 mm de alto contraste para porta-paletes e estantes com seta de nível e Code 128.',
    width: 100,
    height: 50,
    unit: 'mm',
    dpmm: 8,
    zpl: `^XA
^CI28
^PW800
^LL400

^FO20,20^GB760,360,4^FS

^FX Faixa lateral invertida indicando o nível / andar
^FO20,20^GB130,360,130^FS
^FO40,56^FR^A0N,30,26^FDNÍVEL^FS
^FO50,110^FR^A0N,130,110^FD02^FS
^FO36,274^FR^A0N,26,24^FD▲ ACIMA^FS
^FO36,314^FR^A0N,20,18^FDZONA PICK^FS

^FX Endereço principal legível à distância
^FO176,38^A0N,24,22^FDENDEREÇO DE ARMAZENAGEM · RUA / PRÉDIO / NÍVEL / APTO^FS
^FO176,74^A0N,104,88^FDA-04-02-01^FS

^FO176,192^GB584,3,3^FS

^FX Código de barras Code 128 para coletor RF
^BY3,2.5,110
^FO210,214^BCN,110,Y,N,N^FDA040201^FS
^XZ`,
  },
  {
    id: 'wms-receiving-quarantine',
    name: 'WMS · Recebimento / Quarentena',
    category: 'WMS',
    description: 'Etiqueta 100×70 mm de entrada de mercadoria com tarja de quarentena, NF, lote e DataMatrix GS1.',
    width: 100,
    height: 70,
    unit: 'mm',
    dpmm: 8,
    zpl: `^XA
^CI28
^PW800
^LL560

^FO20,20^GB760,520,3^FS

^FX Tarja de status em destaque
^FO20,20^GB760,82,82^FS
^FO40,40^FR^A0N,44,40^FDQUARENTENA · AGUARDANDO CQ^FS

^FX Dados do recebimento
^FO40,120^A0N,20,18^FDFORNECEDOR^FS
^FO40,144^A0N,28,26^FDINDÚSTRIA METALÚRGICA PAULISTA LTDA^FS

^FO20,184^GB760,2,2^FS

^FO40,200^A0N,20,18^FDITEM / SKU^FS
^FO40,224^A0N,34,30^FDSKU-88410-BR^FS
^FO360,184^GB2,92,2^FS

^FO380,200^A0N,20,18^FDNOTA FISCAL^FS
^FO380,224^A0N,30,28^FDNF 001.928.440^FS

^FO20,276^GB760,2,2^FS

^FO40,294^A0N,20,18^FDLOTE FORNECEDOR^FS
^FO40,318^A0N,30,28^FDL26-9940B^FS

^FO40,364^A0N,20,18^FDDATA RECEBIMENTO          QTD RECEBIDA^FS
^FO40,388^A0N,28,26^FD22/12/2026                 240 UN^FS

^FO40,444^A0N,22,20^FDCONFERENTE: __________________^FS
^FO40,484^A0N,20,18^FDLIBERAÇÃO CQ: [  ] APROVADO   [  ] BLOQUEADO^FS

^FX DataMatrix GS1 de rastreabilidade interna
^FO578,300^BXN,7,200^FD(01)17898357410029(10)L269940B(17)280630^FS
^FO578,494^A0N,18,16^FDGS1 DataMatrix^FS
^XZ`,
  },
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
  id: string;
  command: string;
  title: string;
  syntax: string;
  description: string;
  snippet: string;
  source?: 'builtin' | 'cloud' | 'override';
  archived?: boolean;
}

export const ZPL_REFERENCE_ITEMS: ZplReferenceItem[] = [
  {
    id: 'cmd-xa-xz',
    command: '^XA ... ^XZ',
    title: 'Início e Fim da Etiqueta',
    syntax: '^XA ... ^XZ',
    description: 'Delimita cada etiqueta no fluxo ZPL. Vários blocos criam múltiplas páginas.',
    snippet: '^XA\n^FO40,40^A0N,36,36^FDNova Etiqueta^FS\n^XZ',
  },
  {
    id: 'cmd-fo',
    command: '^FO',
    title: 'Origem do Campo (Field Origin)',
    syntax: '^FOx,y',
    description: 'Define a posição superior esquerda (em dots) para texto, gráficos ou código de barras.',
    snippet: '^FO40,80^A0N,30,30^FDTexto posicionado^FS',
  },
  {
    id: 'cmd-a0',
    command: '^A0',
    title: 'Fonte Escalável Padrão',
    syntax: '^A0o,h,w',
    description: 'Fonte sans-serif padrão Zebra. Orientação (N/R/I/B), altura (h) e largura (w) em dots.',
    snippet: '^FO40,120^A0N,42,36^FDTítulo em Destaque^FS',
  },
  {
    id: 'cmd-fb',
    command: '^FB',
    title: 'Bloco de Texto com Quebra e Alinhamento',
    syntax: '^FBwidth,maxLines,spacing,just,indent',
    description: 'Quebra linhas automaticamente na largura informada com alinhamento L, C, R ou J. Use \\& para quebra manual.',
    snippet: '^FO40,170^A0N,26,24^FB420,3,4,C,0^FDTexto centralizado com quebra automática de linha^FS',
  },
  {
    id: 'cmd-gb',
    command: '^GB',
    title: 'Retângulo, Linha ou Caixa Preenchida',
    syntax: '^GBw,h,thickness,color,rounding',
    description: 'Desenha linhas horizontais/verticais, bordas ou blocos sólidos (quando thickness >= menor lado).',
    snippet: '^FO40,240^GB400,60,3,B,2^FS',
  },
  {
    id: 'cmd-fr',
    command: '^FR',
    title: 'Inversão de Campo (Field Reverse)',
    syntax: '^FR',
    description: 'Inverte preto/branco sobre o fundo. Ideal para texto branco sobre retângulo preto.',
    snippet: '^FO40,320^GB320,56,56^FS\n^FO60,334^FR^A0N,30,28^FDTARJA INVERTIDA^FS',
  },
  {
    id: 'cmd-bc',
    command: '^BC',
    title: 'Código de Barras Code 128',
    syntax: '^BCo,h,printText,above,check,mode',
    description: 'Padrão logístico mais usado. Combine com ^BY para ajustar espessura das barras.',
    snippet: '^BY3,2.5,100\n^FO40,400^BCN,100,Y,N,N^FD123456789012^FS',
  },
  {
    id: 'cmd-bq',
    command: '^BQ',
    title: 'QR Code',
    syntax: '^BQo,model,magnification',
    description: 'Gera QR Code escalável (magnification de 1 a 10). Use prefixo QA, ou MA, no ^FD.',
    snippet: '^FO40,530^BQN,2,5^FDQA,https://exemplo.com.br/rastreio^FS',
  },
  {
    id: 'cmd-be',
    command: '^BE',
    title: 'Código de Barras EAN-13',
    syntax: '^BEo,h,printText,above',
    description: 'Código comercial de 13 dígitos para produtos de varejo.',
    snippet: '^BY3,2,90\n^FO40,530^BEN,90,Y,N^FD7898357410022^FS',
  },
  {
    id: 'cmd-bx',
    command: '^BX',
    title: 'DataMatrix (ECC 200)',
    syntax: '^BXo,h,quality',
    description: 'Código 2D compacto muito usado em indústria, logística GS1 e saúde.',
    snippet: '^FO40,530^BXN,6,200^FD(01)07891234567895(10)LOTE01^FS',
  },
  {
    id: 'cmd-gc-ge',
    command: '^GC / ^GE',
    title: 'Círculo e Elipse',
    syntax: '^GCdiameter,thickness,color',
    description: 'Desenha círculos ou selos preenchidos/vazados diretamente em ZPL.',
    snippet: '^FO40,530^GC80,4,B^FS',
  },
];
