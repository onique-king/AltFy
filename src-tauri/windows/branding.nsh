!define MUI_BGCOLOR "111114"
!define MUI_TEXTCOLOR "F4F4F5"
!define MUI_INSTFILESPAGE_COLORS "F4F4F5 111114"
!define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_CUSTOMFUNCTION_GUIINIT AltFyBrand
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.AltFyBrand

!macro AltFyColors
  SetCtlColors $mui.Button.Next FFFFFF DC2626
  SetCtlColors $mui.Branding.Text BDBDC4 111114
!macroend

Function AltFyBrand
  !insertmacro AltFyColors
FunctionEnd

Function un.AltFyBrand
  !insertmacro AltFyColors
FunctionEnd
