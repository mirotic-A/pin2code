                PRESERVE8
                THUMB
                AREA STACK, NOINIT, READWRITE, ALIGN=3
Stack_Mem       SPACE 0x400
                EXPORT __initial_sp
__initial_sp
                AREA HEAP, NOINIT, READWRITE, ALIGN=3
                EXPORT __heap_base
                EXPORT __heap_limit
__heap_base
__heap_limit
                AREA RESET, DATA, READONLY
                EXPORT __Vectors
                IMPORT SysTick_Handler
__Vectors       DCD __initial_sp
                DCD Reset_Handler
                GBLA slot
slot            SETA 2
                WHILE slot < 76
                IF slot = 15
                DCD SysTick_Handler
                ELSE
                DCD Default_Handler
                ENDIF
slot            SETA slot + 1
                WEND
                AREA |.text|, CODE, READONLY
                IMPORT __main
                EXPORT Reset_Handler
Reset_Handler   PROC
                B __main
                ENDP
Default_Handler PROC
                B Default_Handler
                ENDP
                END
