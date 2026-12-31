target_sources(tenon_native PRIVATE
    native/assets/grid.c native/assets/land_edges.c native/assets/land_weld.c
    native/assets/regions.c native/assets/region_io.c native/assets/region_cache.c native/assets/region_sources.c
    native/assets/region_index.c
    native/assets/page_writer.c native/assets/pages.c native/assets/page_cache.c native/assets/page_draw.c
    native/assets/page_pressure.c
    native/assets/blit.c native/assets/sprite.c
    native/assets/paint_eval.c native/assets/paint_pattern.c native/assets/paint_bake.c
    native/assets/paint_draw.c native/assets/paint_input.c native/assets/paint_edit.c native/assets/paint_update.c
    native/assets/atlas.c native/assets/map_views.c native/assets/atlas_reuse.c native/assets/atlas_handoff.c
    native/assets/irradiance.c native/assets/dome.c native/assets/mips.c native/assets/image.c native/assets/maps.c
    native/assets/mipfile.c native/assets/mipatlas.c native/assets/mipbudget.c
    native/assets/tile_index.c native/assets/tile_plan.c native/assets/tile_pages.c
    native/assets/tile_view.c native/assets/tile_probe.c
    native/assets/compressed.c native/assets/model_cache.c native/assets/attributes.c
    native/assets/pose_solver.c
    native/assets/document.c native/assets/motion.c native/assets/layout.c native/assets/primitive.c native/assets/properties.c
)
