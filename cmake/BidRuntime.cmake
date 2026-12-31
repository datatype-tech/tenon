# Compile the exact runtime shipped with this compiler. Referencing the
# private collection layout or replacing individual accessors is unnecessary.
set(arena portable/src/arena.c)
if(TENON_BID_RUNTIME AND EXISTS "${TENON_BID_RUNTIME}/core.c")
    set_property(SOURCE ${arena} PROPERTY INCLUDE_DIRECTORIES "${TENON_BID_RUNTIME}")
    if(EXISTS "${TENON_BID_RUNTIME}/collections.c" AND EXISTS "${TENON_BID_RUNTIME}/math.c")
        set_property(SOURCE ${arena} APPEND PROPERTY COMPILE_DEFINITIONS TENON_BID_BATCH=1)
        include(CheckCCompilerFlag)
        check_c_compiler_flag("-fno-semantic-interposition" TENON_LOCAL_CALLS)
        if(TENON_LOCAL_CALLS)
            set_property(SOURCE ${arena} APPEND PROPERTY COMPILE_OPTIONS -fno-semantic-interposition)
        endif()
        # TLSDESC keeps dynamic loading possible when the application or
        # editor has already created worker threads. Do not force initial-exec.
        if(CMAKE_SYSTEM_PROCESSOR MATCHES "^(x86_64|AMD64)$")
            check_c_compiler_flag("-mtls-dialect=gnu2" TENON_TLS_DESCRIPTORS)
            if(TENON_TLS_DESCRIPTORS)
                set_property(SOURCE ${arena} native/render/cpu/workers.c
                    APPEND PROPERTY COMPILE_OPTIONS -mtls-dialect=gnu2)
            endif()
        endif()
    endif()
else()
    set_property(SOURCE ${arena} PROPERTY COMPILE_DEFINITIONS TENON_NO_BID_SOURCE=1)
endif()
unset(arena)
