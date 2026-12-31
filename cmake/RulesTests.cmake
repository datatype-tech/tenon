foreach(case ability_schema abilities ability_replay)
    tenon_bid_test(game.${case} ${case} "${CMAKE_CURRENT_SOURCE_DIR}/tests/ability-cases.json")
endforeach()
tenon_bid_test(game.ability_impact ability_impact "${CMAKE_CURRENT_SOURCE_DIR}/tests/impact-cases.json")
tenon_bid_test(game.behavior behavior "${CMAKE_CURRENT_SOURCE_DIR}/tests/behavior-cases.json")
tenon_bid_test(game.logic_values logic_values "${CMAKE_CURRENT_SOURCE_DIR}/tests/logic-values.json")
tenon_bid_test(game.logic_parameters logic_parameters "${CMAKE_CURRENT_SOURCE_DIR}/tests/logic-parameters.json")
tenon_bid_test(game.logic_nodes logic_nodes "${CMAKE_CURRENT_SOURCE_DIR}/tests/logic-nodes.json")
tenon_bid_test(game.logic_textures logic_textures "${CMAKE_CURRENT_SOURCE_DIR}/tests/logic-textures.json" "${CMAKE_BINARY_DIR}")
tenon_bid_test(game.logic_variant logic_variant
    "${CMAKE_CURRENT_SOURCE_DIR}/tests/logic-variants.json"
    "${CMAKE_CURRENT_SOURCE_DIR}/samples/levels/Stage.tnm")
tenon_bid_test(game.logic_surface logic_surface
    "${CMAKE_CURRENT_SOURCE_DIR}/tests/logic-cases.json"
    "${CMAKE_CURRENT_SOURCE_DIR}/samples/levels/Stage.tnm")
tenon_bid_test(game.logic logic "${CMAKE_CURRENT_SOURCE_DIR}/tests/logic-cases.json")
