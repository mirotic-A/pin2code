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
__Vectors       DCD __initial_sp
                DCD Reset_Handler
                GBLA vector_index
vector_index    SETA 0
                WHILE vector_index < 74
                DCD Default_Handler
vector_index    SETA vector_index + 1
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
