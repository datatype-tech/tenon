function(tenon_configure_engine)
    if(NOT TARGET SDL3::SDL3-static)
        message(FATAL_ERROR "tenon_engine requires SDL3::SDL3-static")
    endif()
    if(NOT TARGET vulkan)
        message(FATAL_ERROR "tenon_engine requires the Vulkan loader target")
    endif()
    if(NOT TARGET Vulkan::Headers)
        message(FATAL_ERROR "tenon_engine requires Vulkan::Headers")
    endif()

    set(engine_sources
        core/EngineRuntime.cpp
        core/ErrorState.cpp
        core/EngineVersion.cpp
        scene/SceneWorld.cpp
        scene/SceneHierarchy.cpp
        scene/SceneIteration.cpp
        scene/SceneBlockName.cpp
        scene/SceneAttributeValue.cpp
        scene/SceneAttributeStore.cpp
        scene/GameWorld.cpp
        scene/SceneRenderBridge.cpp
        core/JobSystem.cpp
        core/FrameArena.cpp
        core/Log.cpp
        input/InputActions.cpp
        input/InputBindings.cpp
        input/InputGamepad.cpp
        input/InputQueries.cpp
        input/InputSystem.cpp
        platform/Sdl3EventPump.cpp
        platform/WindowHost.cpp
        platform/Sdl3WindowBackend.cpp
        render/FrameRenderer.cpp
        render/FrameRendererState.cpp
        render/FrameRendererInfo.cpp
        render/RenderCpuTracer.cpp
        render/RenderGeometryState.cpp
        render/RenderPrimitives.cpp
        render/RenderPrimitiveCurved.cpp
        render/RenderCameraApi.cpp
        render/RenderCameraState.cpp
        render/RenderGeometryApi.cpp
        render/RenderMaterialState.cpp
        render/RenderMaterialApi.cpp
        render/RenderImageApi.cpp
        render/RenderImageExport.cpp
        render/RenderImageResolve.cpp
        render/RenderDenoiser.cpp
        render/RenderOfflineApi.cpp
        render/RenderOfflineVulkanScene.cpp
        render/RenderFrameData.cpp
        render/RenderFrameCamera.cpp
        render/RenderFrameGeometry.cpp
        render/RenderLighting.cpp
        render/RenderPhysicalSky.cpp
        render/RenderLightCluster.cpp
        render/RenderPathTracer.cpp
        render/VulkanContext.cpp
        render/VulkanDevice.cpp
        render/VulkanRayTracingFunctions.cpp
        render/VulkanRayTracingSupport.cpp
        render/VulkanFrame.cpp
        render/VulkanRenderPass.cpp
        render/VulkanSwapchain.cpp
        render/VulkanOfflineAov.cpp
        render/VulkanOfflineDenoisePass.cpp
        render/VulkanOfflineDenoiser.cpp
        render/VulkanOfflineHistory.cpp
        render/VulkanOfflineCamera.cpp
        render/VulkanOfflinePipeline.cpp
        render/VulkanOfflinePipelineBuild.cpp
        render/VulkanOfflineRenderFrame.cpp
        render/VulkanOfflineRenderer.cpp
        render/VulkanOfflineScene.cpp
        render/VulkanOfflineSceneAcceleration.cpp
        render/VulkanOfflineSceneReuse.cpp
        render/VulkanOfflineSceneGeometry.cpp
        render/VulkanOfflineSceneResources.cpp
        render/VulkanOfflineShaderBindingTable.cpp
        render/VulkanOfflineTarget.cpp
        render/VulkanOfflineTransform.cpp
        mortis/MortisApi.cpp
        mortis/JoineryGraph.cpp
        mortis/MortisBuffer.cpp
        mortis/MortisFrameCopy.cpp
        mortis/MortisPipeline.cpp
        mortis/MortisPipelineBuild.cpp
        mortis/MortisScene.cpp
        mortis/MortisShaderBindingTable.cpp
        mortis/MortisShaderCompiler.cpp
        mortis/MortisTarget.cpp
        mortis/MortisTracer.cpp
        mortis/MortisTracerReadback.cpp
        mortis/MortisFrameTracer.cpp
        mortis/MortisFramePresent.cpp
        mortis/MortisFrameReadback.cpp
        mortis/MortisPresentPipeline.cpp
        mortis/MortisPresentPipelineBuild.cpp
    )

    add_library(tenon_engine SHARED ${engine_sources})
    add_library(Tenon::Engine ALIAS tenon_engine)
    target_include_directories(tenon_engine
        PUBLIC "${PROJECT_SOURCE_DIR}/include"
            "${PROJECT_SOURCE_DIR}/render/include"
        PRIVATE "${PROJECT_SOURCE_DIR}" "${PROJECT_SOURCE_DIR}/third_party/stb")
    target_compile_features(tenon_engine PUBLIC cxx_std_17)
    target_compile_definitions(tenon_engine PRIVATE
        TENON_ENGINE_BUILD
        SDL_MAIN_HANDLED)
    target_link_libraries(tenon_engine
        PRIVATE SDL3::SDL3-static Vulkan::Headers stb_image_write glslang
            glslang-default-resource-limits OpenImageDenoise
        PUBLIC vulkan)
    if(MSVC)
        target_compile_options(tenon_engine PRIVATE /W4)
    else()
        target_compile_options(tenon_engine PRIVATE -Wall -Wextra -Wpedantic)
        # sqrt keeps its IEEE result and no longer calls libm to set errno.
        set_source_files_properties(
            render/RenderCpuTracer.cpp
            render/RenderPathTracer.cpp
            render/RenderLighting.cpp
            render/RenderPhysicalSky.cpp
            PROPERTIES COMPILE_OPTIONS -fno-math-errno)
    endif()
    set_target_properties(tenon_engine PROPERTIES
        OUTPUT_NAME tenon_engine
        VERSION ${PROJECT_VERSION}
        SOVERSION 3
        CXX_VISIBILITY_PRESET hidden
        VISIBILITY_INLINES_HIDDEN ON)

    add_library(tenon_asset STATIC
        asset/GltfScene.cpp
        asset/GltfAccessors.cpp
        asset/GltfMaterials.cpp
        asset/GltfNodes.cpp)
    add_library(Tenon::Asset ALIAS tenon_asset)
    target_include_directories(tenon_asset PUBLIC "${PROJECT_SOURCE_DIR}")
    target_compile_features(tenon_asset PUBLIC cxx_std_17)
    target_link_libraries(tenon_asset PRIVATE cgltf)
    if(MSVC)
        target_compile_options(tenon_asset PRIVATE /W4)
    else()
        target_compile_options(tenon_asset PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()

    add_executable(tenon_window_sample samples/WindowClearSample.c)
    target_link_libraries(tenon_window_sample PRIVATE tenon_engine)
    if(MSVC)
        target_compile_options(tenon_window_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_window_sample PRIVATE -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_window_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_mortis_sample samples/MortisTriangleSample.c)
    target_link_libraries(tenon_mortis_sample PRIVATE tenon_engine)
    if(MSVC)
        target_compile_options(tenon_mortis_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_mortis_sample PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_mortis_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_offline_cube_sample samples/OfflineCubeSample.c)
    target_link_libraries(tenon_offline_cube_sample PRIVATE tenon_engine)
    if(MSVC)
        target_compile_options(tenon_offline_cube_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_offline_cube_sample PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_offline_cube_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_mortis_frame_sample
        samples/MortisFrameSample.c)
    target_link_libraries(tenon_mortis_frame_sample PRIVATE tenon_engine)
    if(MSVC)
        target_compile_options(tenon_mortis_frame_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_mortis_frame_sample PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_mortis_frame_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_offline_showcase_sample
        samples/OfflineShowcaseSample.c)
    target_link_libraries(tenon_offline_showcase_sample PRIVATE tenon_engine)
    if(NOT MSVC)
        target_link_libraries(tenon_offline_showcase_sample PRIVATE m)
    endif()
    if(MSVC)
        target_compile_options(tenon_offline_showcase_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_offline_showcase_sample PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_offline_showcase_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_sunlit_gallery_sample
        samples/SunlitGallerySample.c
        samples/GalleryWorld.c)
    target_link_libraries(tenon_sunlit_gallery_sample PRIVATE tenon_engine)
    if(NOT MSVC)
        target_link_libraries(tenon_sunlit_gallery_sample PRIVATE m)
    endif()
    set_target_properties(tenon_sunlit_gallery_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_joinery_demo_sample
        samples/JoineryDemoSample.c
        samples/JoineryDemoWorld.c)
    target_link_libraries(tenon_joinery_demo_sample PRIVATE tenon_engine)
    if(NOT MSVC)
        target_link_libraries(tenon_joinery_demo_sample PRIVATE m)
    endif()
    if(MSVC)
        target_compile_options(tenon_joinery_demo_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_joinery_demo_sample PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_joinery_demo_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_studio_demo_sample
        samples/StudioDemoSample.c
        samples/StudioWorld.c)
    target_link_libraries(tenon_studio_demo_sample PRIVATE tenon_engine)
    if(NOT MSVC)
        target_link_libraries(tenon_studio_demo_sample PRIVATE m)
    endif()
    if(MSVC)
        target_compile_options(tenon_studio_demo_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_studio_demo_sample PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_studio_demo_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_surface_demo_sample
        samples/SurfaceDemoSample.c
        samples/SurfaceDemoWorld.c)
    target_link_libraries(tenon_surface_demo_sample PRIVATE tenon_engine)
    if(NOT MSVC)
        target_link_libraries(tenon_surface_demo_sample PRIVATE m)
    endif()
    if(MSVC)
        target_compile_options(tenon_surface_demo_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_surface_demo_sample PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_surface_demo_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    add_executable(tenon_game_sample
        samples/GameSample.c
        samples/GameSession.c
        samples/GameFrame.c
        samples/GalleryWorld.c)
    target_link_libraries(tenon_game_sample PRIVATE tenon_engine)
    if(NOT MSVC)
        target_link_libraries(tenon_game_sample PRIVATE m)
    endif()
    if(MSVC)
        target_compile_options(tenon_game_sample PRIVATE /W4)
    else()
        target_compile_options(tenon_game_sample PRIVATE
            -Wall -Wextra -Wpedantic)
    endif()
    set_target_properties(tenon_game_sample PROPERTIES
        C_STANDARD 99
        C_STANDARD_REQUIRED ON
        C_EXTENSIONS OFF
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/samples")

    if(TENON_BUILD_TESTS)
        add_executable(tenon_engine_abi_test tests/EngineAbiTest.c)
        target_link_libraries(tenon_engine_abi_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_engine_abi_test PRIVATE /W4)
        else()
            target_compile_options(tenon_engine_abi_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_engine_abi_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_engine_abi COMMAND tenon_engine_abi_test)

        add_executable(tenon_input_test tests/InputSystemTest.c)
        target_link_libraries(tenon_input_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_input_test PRIVATE /W4)
        else()
            target_compile_options(tenon_input_test PRIVATE
                -Wall -Wextra -Wpedantic)
            target_link_libraries(tenon_input_test PRIVATE m)
        endif()
        set_target_properties(tenon_input_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_input COMMAND tenon_input_test)

        add_executable(tenon_offline_cube_test tests/OfflineCubeTest.c)
        target_link_libraries(tenon_offline_cube_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_offline_cube_test PRIVATE /W4)
        else()
            target_compile_options(tenon_offline_cube_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_offline_cube_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_offline_cube COMMAND tenon_offline_cube_test)

        add_executable(tenon_render_aov_test tests/RenderAovTest.c)
        target_link_libraries(tenon_render_aov_test PRIVATE tenon_engine)
        if(NOT MSVC)
            target_link_libraries(tenon_render_aov_test PRIVATE m)
        endif()
        if(MSVC)
            target_compile_options(tenon_render_aov_test PRIVATE /W4)
        else()
            target_compile_options(tenon_render_aov_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_render_aov_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_render_aov COMMAND tenon_render_aov_test)

        add_executable(tenon_render_denoise_test tests/RenderDenoiseTest.c)
        target_link_libraries(tenon_render_denoise_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_render_denoise_test PRIVATE /W4)
        else()
            target_compile_options(tenon_render_denoise_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_render_denoise_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_render_denoise COMMAND tenon_render_denoise_test)

        add_executable(tenon_render_shadow_test tests/RenderShadowTest.c)
        target_link_libraries(tenon_render_shadow_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_render_shadow_test PRIVATE /W4)
        else()
            target_compile_options(tenon_render_shadow_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_render_shadow_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_render_shadow COMMAND tenon_render_shadow_test)

        add_executable(tenon_render_camera_lens_test
            tests/RenderCameraLensTest.c)
        target_link_libraries(tenon_render_camera_lens_test PRIVATE
            tenon_engine)
        if(NOT MSVC)
            target_link_libraries(tenon_render_camera_lens_test PRIVATE m)
        endif()
        if(MSVC)
            target_compile_options(tenon_render_camera_lens_test PRIVATE /W4)
        else()
            target_compile_options(tenon_render_camera_lens_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_render_camera_lens_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_render_camera_lens
            COMMAND tenon_render_camera_lens_test)

        add_executable(tenon_render_physical_sky_test
            tests/RenderPhysicalSkyTest.c)
        target_link_libraries(tenon_render_physical_sky_test PRIVATE
            tenon_engine)
        if(NOT MSVC)
            target_link_libraries(tenon_render_physical_sky_test PRIVATE m)
        endif()
        if(MSVC)
            target_compile_options(tenon_render_physical_sky_test PRIVATE /W4)
        else()
            target_compile_options(tenon_render_physical_sky_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_render_physical_sky_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_render_physical_sky
            COMMAND tenon_render_physical_sky_test)

        add_executable(tenon_offline_vulkan_test tests/OfflineVulkanApiTest.c)
        target_link_libraries(tenon_offline_vulkan_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_offline_vulkan_test PRIVATE /W4)
        else()
            target_compile_options(tenon_offline_vulkan_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_offline_vulkan_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_offline_vulkan COMMAND tenon_offline_vulkan_test)
        set_tests_properties(tenon_offline_vulkan PROPERTIES
            SKIP_RETURN_CODE 77)

        add_executable(tenon_gpu_export_parity_test
            tests/GpuExportParityTest.c)
        target_link_libraries(tenon_gpu_export_parity_test PRIVATE
            tenon_engine)
        if(MSVC)
            target_compile_options(tenon_gpu_export_parity_test PRIVATE /W4)
        else()
            target_compile_options(tenon_gpu_export_parity_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_gpu_export_parity_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_gpu_export_parity
            COMMAND tenon_gpu_export_parity_test)
        set_tests_properties(tenon_gpu_export_parity PROPERTIES
            SKIP_RETURN_CODE 77)

        add_executable(tenon_gpu_pbr_test tests/GpuPbrTest.c)
        target_link_libraries(tenon_gpu_pbr_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_gpu_pbr_test PRIVATE /W4)
        else()
            target_compile_options(tenon_gpu_pbr_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_gpu_pbr_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_gpu_pbr COMMAND tenon_gpu_pbr_test)
        set_tests_properties(tenon_gpu_pbr PROPERTIES
            SKIP_RETURN_CODE 77)

        add_executable(tenon_gpu_denoise_test tests/GpuDenoiseTest.c)
        target_link_libraries(tenon_gpu_denoise_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_gpu_denoise_test PRIVATE /W4)
        else()
            target_compile_options(tenon_gpu_denoise_test PRIVATE
                -Wall -Wextra -Wpedantic)
            target_link_libraries(tenon_gpu_denoise_test PRIVATE m)
        endif()
        set_target_properties(tenon_gpu_denoise_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_gpu_denoise COMMAND tenon_gpu_denoise_test)
        set_tests_properties(tenon_gpu_denoise PROPERTIES
            SKIP_RETURN_CODE 77)

        add_executable(tenon_gpu_temporal_test tests/GpuTemporalTest.c)
        target_link_libraries(tenon_gpu_temporal_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_gpu_temporal_test PRIVATE /W4)
        else()
            target_compile_options(tenon_gpu_temporal_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_gpu_temporal_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_gpu_temporal COMMAND tenon_gpu_temporal_test)
        set_tests_properties(tenon_gpu_temporal PROPERTIES
            SKIP_RETURN_CODE 77)

        add_executable(tenon_joinery_test tests/JoineryDryFitTest.cpp
            mortis/JoineryGraph.cpp)
        target_include_directories(tenon_joinery_test PRIVATE
            "${PROJECT_SOURCE_DIR}")
        target_link_libraries(tenon_joinery_test PRIVATE Vulkan::Headers)
        target_compile_features(tenon_joinery_test PRIVATE cxx_std_17)
        if(MSVC)
            target_compile_options(tenon_joinery_test PRIVATE /W4)
        else()
            target_compile_options(tenon_joinery_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        add_test(NAME tenon_joinery_dry_fit COMMAND tenon_joinery_test)

        add_executable(tenon_job_system_test tests/JobSystemTest.cpp
            core/JobSystem.cpp core/FrameArena.cpp core/Log.cpp)
        target_include_directories(tenon_job_system_test PRIVATE
            "${PROJECT_SOURCE_DIR}")
        target_compile_features(tenon_job_system_test PRIVATE cxx_std_17)
        target_link_libraries(tenon_job_system_test PRIVATE Threads::Threads)
        if(MSVC)
            target_compile_options(tenon_job_system_test PRIVATE /W4)
        else()
            target_compile_options(tenon_job_system_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        add_test(NAME tenon_job_system COMMAND tenon_job_system_test)

        add_executable(tenon_scene_world_test tests/SceneWorldTest.cpp
            scene/SceneWorld.cpp scene/SceneHierarchy.cpp
            scene/SceneIteration.cpp)
        target_include_directories(tenon_scene_world_test PRIVATE
            "${PROJECT_SOURCE_DIR}")
        target_compile_features(tenon_scene_world_test PRIVATE cxx_std_17)
        if(MSVC)
            target_compile_options(tenon_scene_world_test PRIVATE /W4)
        else()
            target_compile_options(tenon_scene_world_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        add_test(NAME tenon_scene_world COMMAND tenon_scene_world_test)

        add_executable(tenon_game_world_test tests/GameWorldTest.cpp
            scene/SceneBlockName.cpp scene/SceneAttributeValue.cpp
            scene/SceneAttributeStore.cpp scene/GameWorld.cpp
            scene/SceneWorld.cpp scene/SceneHierarchy.cpp
            scene/SceneIteration.cpp)
        target_include_directories(tenon_game_world_test PRIVATE
            "${PROJECT_SOURCE_DIR}")
        target_compile_features(tenon_game_world_test PRIVATE cxx_std_17)
        if(MSVC)
            target_compile_options(tenon_game_world_test PRIVATE /W4)
        else()
            target_compile_options(tenon_game_world_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        add_test(NAME tenon_game_world COMMAND tenon_game_world_test)

        add_executable(tenon_level_load_test tests/LevelLoadTest.cpp
            world/LevelLoad.cpp
            scene/SceneBlockName.cpp scene/SceneAttributeValue.cpp
            scene/SceneAttributeStore.cpp scene/GameWorld.cpp
            scene/SceneWorld.cpp scene/SceneHierarchy.cpp
            scene/SceneIteration.cpp)
        target_include_directories(tenon_level_load_test PRIVATE
            "${PROJECT_SOURCE_DIR}")
        target_compile_features(tenon_level_load_test PRIVATE cxx_std_17)
        target_link_libraries(tenon_level_load_test PRIVATE tenon::tml)
        if(MSVC)
            target_compile_options(tenon_level_load_test PRIVATE /W4)
        else()
            target_compile_options(tenon_level_load_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        add_test(NAME tenon_level_load COMMAND tenon_level_load_test)

        add_executable(tenon_scene_render_bridge_test
            tests/SceneRenderBridgeTest.cpp scene/SceneRenderBridge.cpp
            scene/SceneWorld.cpp scene/SceneHierarchy.cpp
            scene/SceneIteration.cpp)
        target_include_directories(tenon_scene_render_bridge_test PRIVATE
            "${PROJECT_SOURCE_DIR}" "${PROJECT_SOURCE_DIR}/include"
            "${PROJECT_SOURCE_DIR}/render/include")
        target_compile_features(tenon_scene_render_bridge_test PRIVATE
            cxx_std_17)
        target_link_libraries(tenon_scene_render_bridge_test PRIVATE
            tenon_engine)
        if(MSVC)
            target_compile_options(tenon_scene_render_bridge_test PRIVATE /W4)
        else()
            target_compile_options(tenon_scene_render_bridge_test PRIVATE
                -Wall -Wextra -Wpedantic)
            target_link_libraries(tenon_scene_render_bridge_test PRIVATE m)
        endif()
        add_test(NAME tenon_scene_render_bridge
            COMMAND tenon_scene_render_bridge_test)

        add_executable(tenon_gltf_scene_test tests/GltfSceneTest.cpp)
        target_include_directories(tenon_gltf_scene_test PRIVATE
            "${PROJECT_SOURCE_DIR}")
        target_compile_features(tenon_gltf_scene_test PRIVATE cxx_std_17)
        target_link_libraries(tenon_gltf_scene_test PRIVATE
            tenon_asset cgltf)
        if(MSVC)
            target_compile_options(tenon_gltf_scene_test PRIVATE /W4)
        else()
            target_compile_options(tenon_gltf_scene_test PRIVATE
                -Wall -Wextra -Wpedantic)
            target_link_libraries(tenon_gltf_scene_test PRIVATE m)
        endif()
        add_test(NAME tenon_gltf_scene COMMAND tenon_gltf_scene_test)

        add_executable(tenon_render_geometry_camera_test
            tests/RenderGeometryCameraTest.cpp
            render/RenderGeometryState.cpp
            render/RenderPrimitives.cpp
            render/RenderPrimitiveCurved.cpp
            render/RenderGeometryApi.cpp
            render/RenderCameraState.cpp
            render/RenderCameraApi.cpp
            core/ErrorState.cpp)
        target_include_directories(tenon_render_geometry_camera_test PRIVATE
            "${PROJECT_SOURCE_DIR}"
            "${PROJECT_SOURCE_DIR}/include"
            "${PROJECT_SOURCE_DIR}/render/include")
        target_compile_features(tenon_render_geometry_camera_test PRIVATE
            cxx_std_17)
        if(MSVC)
            target_compile_options(tenon_render_geometry_camera_test PRIVATE
                /W4)
        else()
            target_compile_options(tenon_render_geometry_camera_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        add_test(NAME tenon_render_geometry_camera
            COMMAND tenon_render_geometry_camera_test)

        add_executable(tenon_mortis_test tests/MortisTriangleTest.c)
        target_link_libraries(tenon_mortis_test PRIVATE tenon_engine)
        if(MSVC)
            target_compile_options(tenon_mortis_test PRIVATE /W4)
        else()
            target_compile_options(tenon_mortis_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_mortis_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_executable(tenon_mortis_runtime_parity_test
            tests/MortisRuntimeParityTest.c)
        target_link_libraries(tenon_mortis_runtime_parity_test PRIVATE
            tenon_engine)
        if(MSVC)
            target_compile_options(tenon_mortis_runtime_parity_test PRIVATE
                /W4)
        else()
            target_compile_options(tenon_mortis_runtime_parity_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_mortis_runtime_parity_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_mortis_runtime_parity
            COMMAND tenon_mortis_runtime_parity_test)
        set_tests_properties(tenon_mortis_runtime_parity PROPERTIES
            ENVIRONMENT "SDL_VIDEODRIVER=offscreen"
            SKIP_RETURN_CODE 77)

        option(TENON_ENABLE_MORTIS_TEST
            "Run the offscreen SDL3 + Vulkan ray tracing smoke test" OFF)
        if(TENON_ENABLE_MORTIS_TEST)
            add_test(NAME tenon_mortis_smoke COMMAND tenon_mortis_test)
            set_tests_properties(tenon_mortis_smoke PROPERTIES
                ENVIRONMENT "SDL_VIDEODRIVER=offscreen"
                SKIP_RETURN_CODE 77)
        endif()

        option(TENON_ENABLE_WINDOW_TEST
            "Run the offscreen SDL3 + Vulkan window smoke test" OFF)
        if(TENON_ENABLE_WINDOW_TEST)
            add_test(NAME tenon_window_smoke
                COMMAND tenon_window_sample --frames 1)
            set_tests_properties(tenon_window_smoke PROPERTIES
                ENVIRONMENT "SDL_VIDEODRIVER=offscreen")
        endif()

        add_executable(tenon_vulkan_offline_test
            tests/VulkanOfflineRenderTest.cpp
            tests/VulkanOfflineShadowTest.cpp
            render/VulkanOfflineAov.cpp
            render/VulkanOfflineDenoisePass.cpp
            render/VulkanOfflineDenoiser.cpp
            render/VulkanOfflineHistory.cpp
            render/VulkanOfflineCamera.cpp
            render/VulkanOfflinePipeline.cpp
            render/VulkanOfflinePipelineBuild.cpp
            render/VulkanOfflineRenderFrame.cpp
            render/VulkanOfflineRenderer.cpp
            render/VulkanOfflineScene.cpp
            render/VulkanOfflineSceneAcceleration.cpp
            render/VulkanOfflineSceneReuse.cpp
            render/VulkanOfflineSceneGeometry.cpp
            render/VulkanOfflineSceneResources.cpp
            render/VulkanOfflineShaderBindingTable.cpp
            render/VulkanOfflineTarget.cpp
            render/VulkanOfflineTransform.cpp
            render/RenderGeometryState.cpp
            render/RenderPrimitives.cpp
            render/RenderPrimitiveCurved.cpp
            render/RenderGeometryApi.cpp
            render/VulkanContext.cpp
            render/VulkanDevice.cpp
            render/VulkanRayTracingFunctions.cpp
            render/VulkanRayTracingSupport.cpp
            mortis/MortisBuffer.cpp
            mortis/MortisShaderCompiler.cpp
            core/ErrorState.cpp)
        target_include_directories(tenon_vulkan_offline_test PRIVATE
            "${PROJECT_SOURCE_DIR}"
            "${PROJECT_SOURCE_DIR}/include"
            "${PROJECT_SOURCE_DIR}/render/include")
        target_compile_features(tenon_vulkan_offline_test PRIVATE cxx_std_17)
        target_link_libraries(tenon_vulkan_offline_test PRIVATE
            Vulkan::Headers SDL3::SDL3-static glslang
            glslang-default-resource-limits vulkan)
        if(MSVC)
            target_compile_options(tenon_vulkan_offline_test PRIVATE /W4)
        else()
            target_compile_options(tenon_vulkan_offline_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        add_test(NAME tenon_vulkan_offline COMMAND tenon_vulkan_offline_test)
        set_tests_properties(tenon_vulkan_offline PROPERTIES
            SKIP_RETURN_CODE 77)

        find_package(Python3 COMPONENTS Interpreter QUIET)
        if(Python3_Interpreter_FOUND)
            add_test(NAME tenon_source_length
                COMMAND ${Python3_EXECUTABLE}
                    "${PROJECT_SOURCE_DIR}/tools/CheckSourceLength.py")
        endif()
    endif()
endfunction()
