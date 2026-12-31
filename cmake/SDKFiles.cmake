install(DIRECTORY engine samples guides templates editor DESTINATION share/tenon
        PATTERN "__pycache__" EXCLUDE PATTERN ".tenon" EXCLUDE)
install(FILES main.bid bid.mod DESTINATION share/tenon)
file(GLOB bid_bindings CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/native/*.bid")
install(FILES ${bid_bindings} DESTINATION share/tenon/native)
install(FILES guides/runtime.md DESTINATION . RENAME README.md)
