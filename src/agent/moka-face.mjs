// Agent-specific blends. The editor and saved movies keep their own
// unmodified expression list. None of these poses authors vowels or gaze.
import {presets as studio} from '../model/body/web/faceShapes.js'
export const presets=[...studio,
  ['soft','다정한 눈빛',{relaxed:.32,smile:.33,cheeks:.14,
    browTiltLeft:.11,browTiltRight:.17,eyeWideLeft:-.125,eyeWideRight:-.09,lipCurve:.15,gleam:.055}],
  ['concern','걱정스러운 표정',{sad:.16,browLiftLeft:.21,browLiftRight:.13,
    browIn:.19,browTiltLeft:.56,browTiltRight:.49,browBend:-.22,lipCurve:-.075,pupilSize:.095,eyeWideLeft:-.11}],
  ['curious','궁금한 표정',{browLiftLeft:.41,browLiftRight:.136,browBend:.36,
    eyeWideLeft:.26,eyeWideRight:.105,pupilSize:.073,gleam:.07,lipCurve:.055}],
  ['playful','장난스러운 미소',{smile:.62,browLiftLeft:.395,browLiftRight:-.12,
    browTiltLeft:-.24,browTiltRight:-.18,lipCurve:.225,cheeks:.17,eyeWideRight:-.19,gleam:.095}],
  ['thoughtful','생각에 잠김',{browLiftLeft:-.105,browLiftRight:.16,browIn:.12,
    browBend:-.19,browTiltLeft:.20,eyeWideLeft:-.23,eyeWideRight:-.20,pupilSize:-.035,lipCurve:-.045}]
]
