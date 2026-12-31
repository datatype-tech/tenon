# Compile the exact same path integrator for isolated worker invocations.
# Only use the runtime from this compiler. A standalone Bid binary may have
# its runtime embedded without also shipping the linkable archive.
set(bid_archive "${bid_bin}/libbidrt.a")
if(NOT EXISTS "${bid_archive}" AND bid_bin MATCHES "/bin$")
    set(bid_archive "${bid_bin}/../lib/libbidrt.a")
endif()
set(workers_default OFF)
if(EXISTS "${bid_archive}")
    set(workers_default ON)
endif()
option(TENON_BID_WORKERS "Parallel Bid live preview and path tracing" "${workers_default}")
target_sources(tenon_native PRIVATE native/render/cpu/workers.c)
if(TENON_BID_WORKERS)
    if(NOT EXISTS "${bid_archive}")
        message(FATAL_ERROR "Install the matching Bid runtime archive or set TENON_BID_WORKERS=OFF")
    endif()
    set(cpu_obj "${generated}/integrator.o")
    set(cpu_entry "native/render/cpu/kernel.bid")
    set(cpu_sources "${bid_sources}")
    list(FILTER cpu_sources INCLUDE REGEX "/(engine/(core|render)|native)/")
    add_custom_command(OUTPUT "${cpu_obj}"
        COMMAND "${CMAKE_COMMAND}" -E make_directory "${generated}"
        COMMAND "${BID}" obj --shared --num64 --root . -O2 "${cpu_entry}" -o "${cpu_obj}"
        DEPENDS ${cpu_sources} bid.mod "${BID}"
        WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
        COMMENT "Compiling the Bid CPU path tracer for parallel film tiles" VERBATIM)
    target_sources(tenon_native PRIVATE "${cpu_obj}" native/render/cpu/pool.c)
    target_compile_definitions(tenon_native PRIVATE TENON_BID_WORKERS=1)
    target_link_libraries(tenon_native PRIVATE "${bid_archive}")
endif()
