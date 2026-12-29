tenon_bid_test(physics.jolt physics)
tenon_bid_test(physics.cloth cloth)
tenon_bid_test(physics.dynamics dynamics)
tenon_bid_test(physics.fluid fluid)
tenon_bid_test(physics.volume volume)
tenon_bid_test(physics.shared shared full)
tenon_bid_test(physics.casts sweep full)
tenon_bid_test(physics.character controller full)
tenon_bid_test(physics.walker walker full)
tenon_bid_test(navigation.perception perception full)
# Exercise the portable shape solver via the same Bid ABI as Jolt, without
# requiring a cross compiler or a window system for CPU-only builds.
add_library(tenon_test_contacts SHARED ${tenon_shared_physics})
target_include_directories(tenon_test_contacts PRIVATE native)
target_link_libraries(tenon_test_contacts PRIVATE m)
foreach(example physics contacts shared sweep controller walker perception)
    tenon_test(physics.portable_${example} "${BID}" run -O2 --root "${CMAKE_CURRENT_SOURCE_DIR}"
        --link "$<TARGET_FILE:tenon_test_contacts>" "${CMAKE_CURRENT_SOURCE_DIR}/tests/bid/${example}.bid" -- lite)
endforeach()
