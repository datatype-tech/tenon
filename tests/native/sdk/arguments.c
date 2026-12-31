#include "contract.h"

#define SR(name) NVSDK_NGX_Parameter_##name
#define FG(name) NVSDK_NGX_DLSSG_Parameter_##name

static Surface* resource(const NVSDK_NGX_Parameter* p, const char* name, bool output) {
    const NVSDK_NGX_Resource_VK* r = pointer(p, name);
    CHECK(r && r->Type == NVSDK_NGX_RESOURCE_VK_TYPE_VK_IMAGEVIEW && r->ReadWrite == output);
    NVSDK_NGX_ImageViewInfo_VK image = r->Resource.ImageViewInfo;
    Surface* s = (Surface*)(void*)image.Image;
    CHECK(s && s->view == image.ImageView && s->format == image.Format);
    CHECK(s->extent.width == image.Width && s->extent.height == image.Height);
    return s;
}

static void plane(const NVSDK_NGX_Parameter* p, const char* name, unsigned slot) {
    CHECK(resource(p, name, slot == OUTPUT_HDR) == &sample.ngx.bridge.images[slot]);
}

void check_create(NVSDK_NGX_Feature id, const NVSDK_NGX_Parameter* p) {
    CHECK(number(p, SR(CreationNodeMask)) == 1 && number(p, SR(VisibilityNodeMask)) == 1);
    VkExtent3D size = sample.ngx.bridge.active;
    if (id == NVSDK_NGX_Feature_FrameGeneration) {
        CHECK(number(p, SR(Width)) == OUT_W && number(p, SR(Height)) == OUT_H);
        CHECK(number(p, FG(InternalWidth)) == size.width);
        CHECK(number(p, FG(InternalHeight)) == size.height);
        CHECK(number(p, FG(DynamicResolution)) == sample.adaptive);
        CHECK(number(p, FG(BackbufferFormat)) == VK_FORMAT_R8G8B8A8_UNORM);
#ifdef NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled
        if (sample.ui)
            CHECK(number(p, FG(UserInterfaceRecompositionEnabled)) == 1);
#endif
        return;
    }
    CHECK(id ==
          (sample.rr ? NVSDK_NGX_Feature_RayReconstruction : NVSDK_NGX_Feature_SuperSampling));
    CHECK(number(p, SR(Width)) == size.width && number(p, SR(Height)) == size.height);
    CHECK(number(p, SR(OutWidth)) == OUT_W && number(p, SR(OutHeight)) == OUT_H);
    CHECK(number(p, SR(PerfQualityValue)) == number(sample.ngx.capabilities, SR(PerfQualityValue)));
    CHECK(number(p, SR(DLSS_Feature_Create_Flags)) ==
          (NVSDK_NGX_DLSS_Feature_Flags_IsHDR | NVSDK_NGX_DLSS_Feature_Flags_MVLowRes |
           NVSDK_NGX_DLSS_Feature_Flags_AutoExposure));
    if (sample.rr) {
        CHECK(number(p, SR(Use_HW_Depth)) == NVSDK_NGX_DLSS_Depth_Type_HW);
        CHECK(number(p, SR(DLSS_Roughness_Mode)) == NVSDK_NGX_DLSS_Roughness_Mode_Packed);
        CHECK(number(p, SR(DLSS_Denoise_Mode)) == NVSDK_NGX_DLSS_Denoise_Mode_DLUnified);
    }
    if (sample.mode == 1)
        CHECK(number(p, sample.rr ? SR(RayReconstruction_Hint_Render_Preset_Quality)
                                  : SR(DLSS_Hint_Render_Preset_Quality)) == (sample.rr ? 6 : 11));
    if (sample.mode == 5)
        CHECK(number(p, sample.rr ? SR(RayReconstruction_Hint_Render_Preset_DLAA)
                                  : SR(DLSS_Hint_Render_Preset_DLAA)) == (sample.rr ? 6 : 11));
}

static void generation(const NVSDK_NGX_Parameter* p) {
    const Scene* s = &sample.frame.scene;
    plane(p, FG(MVecs), INPUT_MOTION);
    plane(p, FG(Depth), INPUT_DEPTH);
    Surface* color = resource(p, FG(Backbuffer), false);
    Surface* hudless = resource(p, FG(HUDLess), false);
    Surface* generated = resource(p, FG(OutputInterpolated), true);
    CHECK(generated != color && generated != hudless);
    bool plain = sample.frame.device_output && !sample.layered;
    CHECK((color == hudless) == plain);
    CHECK(sample.sampling == sample.layered);
#ifdef NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled
    if (sample.ui) {
        Surface* alpha = resource(p, FG(UIAlpha), false);
        CHECK(alpha->format == VK_FORMAT_R8_UNORM);
        CHECK(number(p, FG(UIAlphaSubrectWidth)) == OUT_W);
        CHECK(number(p, FG(UIAlphaSubrectHeight)) == OUT_H);
        uint8_t* data = alpha->staging.mapped;
        CHECK(data[0] == (plain ? 0 : 255));
        CHECK(data[1] == (plain ? 0 : 160));
    } else
        CHECK(!pointer(p, FG(UIAlpha)));
#endif
    CHECK(((uint8_t*)color->staging.mapped)[0] == (plain ? 51 : 73));
    CHECK(((uint8_t*)hudless->staging.mapped)[0] == (sample.frame.device_output ? 51 : 19));
    CHECK(number(p, FG(MultiFrameCount)) == sample.factor - 1);
    CHECK(number(p, FG(MultiFrameIndex)) == ++sample.calls);
    CHECK(number(p, FG(BackbufferFrameID)) == sample.frame_id);
    CHECK(number(p, FG(Reset)) == sample.reset);
    CHECK(number(p, FG(CameraMotionIncluded)) == 1);
    CHECK(number(p, FG(DepthInverted)) == 0 && number(p, FG(ColorBuffersHDR)) == 0);
    CHECK(number(p, FG(CameraNear)) == .25 && number(p, FG(CameraFar)) == 500);
    CHECK(number(p, FG(CameraPosX)) == s->current.origin.x);
    CHECK(number(p, FG(CameraFwdZ)) == -1 && number(p, FG(CameraUpY)) == 1);
    CHECK(number(p, FG(OrthoProjection)) == s->current.origin.w);
    CHECK(number(p, FG(JitterOffsetX)) == s->jitter.x &&
          number(p, FG(JitterOffsetY)) == s->jitter.y);
    CHECK(fabs(number(p, FG(MvecScaleX)) * s->width - 1) < 1e-6);
    CHECK(fabs(number(p, FG(MvecScaleY)) * s->height - 1) < 1e-6);
    CHECK(number(p, FG(MVecsSubrectWidth)) == s->width);
    CHECK(number(p, FG(DepthSubrectHeight)) == s->height);
    CHECK(number(p, FG(InputBackbufferSubrectWidth)) == OUT_W);
    CHECK(number(p, FG(HUDLessSubrectHeight)) == OUT_H);
    CHECK(number(p, FG(OutputInterpolatedSubrectWidth)) == OUT_W);
    const float* transform = pointer(p, FG(ClipToPrevClip));
    CHECK(transform && fabsf(transform[0] - 1) < 1e-6f);
    if (sample.reset)
        CHECK(fabsf(transform[12]) < 1e-6f);
    else
        CHECK(fabsf(transform[12]) > .01f);
}

void check_evaluate(NVSDK_NGX_Feature id, const NVSDK_NGX_Parameter* p) {
    if (id == NVSDK_NGX_Feature_FrameGeneration) {
        generation(p);
        return;
    }
    const Scene* s = &sample.frame.scene;
    plane(p, SR(Color), INPUT_HDR);
    plane(p, SR(Depth), INPUT_DEPTH);
    plane(p, SR(MotionVectors), INPUT_MOTION);
    plane(p, SR(Output), OUTPUT_HDR);
    if ((s->options & FILM_PARTICLE_BIAS) && !sample.frame.guides_changed)
        CHECK(resource(p, SR(DLSS_Input_Bias_Current_Color_Mask), false) ==
              &sample.ngx.bridge.bias);
    else
        CHECK(!pointer(p, SR(DLSS_Input_Bias_Current_Color_Mask)));
    CHECK(number(p, SR(DLSS_Render_Subrect_Dimensions_Width)) == s->width);
    CHECK(number(p, SR(DLSS_Render_Subrect_Dimensions_Height)) == s->height);
    CHECK(number(p, SR(Reset)) == sample.reset);
    CHECK(number(p, SR(MV_Scale_X)) == 1 && number(p, SR(MV_Scale_Y)) == 1);
    CHECK(number(p, SR(Jitter_Offset_X)) == s->jitter.x &&
          number(p, SR(Jitter_Offset_Y)) == s->jitter.y);
    CHECK(number(p, SR(FrameTimeDeltaInMsec)) == 20);
    if (sample.rr) {
        plane(p, SR(DiffuseAlbedo), INPUT_DIFFUSE);
        plane(p, SR(SpecularAlbedo), INPUT_SPECULAR);
        plane(p, SR(GBuffer_Normals), INPUT_NORMAL);
        plane(p, SR(DLSSD_SpecularHitDistance), INPUT_DISTANCE);
        const float* view = pointer(p, SR(DLSS_WORLD_TO_VIEW_MATRIX));
        const float* projection = pointer(p, SR(DLSS_VIEW_TO_CLIP_MATRIX));
        CHECK(view && view[12] == -s->current.origin.x);
        CHECK(projection && projection[15] == s->current.origin.w);
    }
}
