// Palette keys preserve the source material classification (lacquer, metal,
// cloth, leaf). A pink enamel pot and a pink upholstered cushion still shade
// differently. Skin, hair, outlines and the character's silk use their own pass.
const scheme={
  // Porcelain painted wood, a warm glaze on exposed edges
  b7784b:0xe0b1a6, d49b68:0xfff5ed, e8b788:0xfff9f0, '926347':0xbb8586,
  a67553:0xd9b5a9, '9b693e':0xdcab97, b87955:0xfaede6, '945947':0xc08774,
  d99a68:0xe5b089,b17c4b:0xd69e78,d59864:0xffe5db,'784331':0x966055,
  f6cf9b:0xfff3ef,cea37c:0xffede4,c9b493:0xefbcc1, ba7248:0xe1ab9d,
  // Wallpaper, cornice, ceiling and wainscot
  f5e6d1:0xffeded,d9c6af:0xfffaf1,f6e5c8:0xfff6f4,f4e5d3:0xffe9ef,
  // Sofa, cushions, throw, double piping
  '91a493':0xf5b9c6,'668980':0xd97d99,a4b9a7:0xffcbd5,'8ca08b':0xfff2ea,
  '94ac9b':0xec9fb2, afc3ac:0xffe2d3, bcc9b0:0xfff3ea,b5c4ae:0xffd8df,
  d1d6be:0xfff1e6,dde4c7:0xfff9ee,e3b080:0xdc7c96, ffe1a2:0xfff1e8,
  f4dcc0:0xfff8ef, b57354:0xd76886,c47a6d:0xc36986,ffdbb9:0xfff7f2,
  fbd2a6:0xffe9e3,dfa794:0xe393a3,
  // Bed and scalloped lamp
  ffeedc:0xfff8f0,f4dece:0xffe3e3,'91a8a0':0xf6b3c5,'55746e':0xd994a1,
  d3996f:0xf2ceb8, a4b7a7:0xf2a5b7, a8b9ad:0xffbcca,c5d0bb:0xfff5ef,
  eccdbc:0xf3d1d8,d79885:0xe191a5,c89275:0xbf6b77,e0a483:0xee8696,'8c9980':0xf5b1bd,
  // Curtain, bow ties and gold trim
  f0c599:0xfaafc0,e2af7a:0xe384a1,daa370:0xe68fa4, ffedae:0xfff6eb,
  ffedc5:0xffeae7,fbd9a2:0xfff4ef,e3ae79:0xc57987,b4794b:0xb86976,
  b67c41:0xe79c94,f2cfac:0xffede4,fff0d2:0xfffbf4,ebc99c:0xffe9e5,
  fff2db:0xfffaf7, fff4e0:0xfff9f2,ab794c:0xc27e6e,b99a75:0xbc8279,
  // Glaze, ceramics and stationery
  '76b4a9':0xffe2ea,'5a857d':0xfff9ee,'61768c':0xe5a7b4,b87351:0xffeee9,
  c27659:0xf8a2b6, b5794c:0xcc7782,ff9672:0xf9829c,ffbe55:0xffbcc5,
  '598b80':0xd56383,'397888':0xc78091,'486b65':0x99606b,
  // A mix of cloth-bound volumes including a few deeper cocoa accents
  '426d77':0x934959,b2675c:0xdf819a,'405373':0x7b555d,'607b60':0xb39baa,
  '80a99c':0xb0c6b2,d6985c:0xefad94,'735979':0xa0768f,'557994':0xcb7a90,
  b15f48:0xbe5c7a,'4f756f':0x928ca3,'7289a3':0xe59aa9,c99448:0xdc997a,
  '768170':0x89a98e,'44576c':0xa26b62,'857084':0xe48ca9,'567960':0x9d8b97
}
const colors=new Map(Object.entries(scheme).map(([key,value])=>[parseInt(key,16),value]))
export const roseColor=key=>colors.get(key)??key
