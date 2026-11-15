# EarnedVoice image generation — end-to-end reference (v5)

Engineering plan: [plan.md](plan.md). All create entry points use one brief-first pipeline. API endpoints and request/response schemas are unchanged. Edit mode intentionally remains separate image-to-image.

## 1. Source map and entry points

| Layer | Source |
|-------|--------|
| Creative orchestration, prompts and dimensions | [creative.py](social-backend/app/social/ai/creative.py) |
| Visual skills | [visual_skills.py](social-backend/app/social/ai/visual_skills.py) |
| Image transport | [image_generator.py](social-backend/app/social/ai/image_generator.py) |
| Bedrock Stability adapter | [bedrock_image.py](social-backend/app/providers/llm/bedrock_image.py) |
| Model selection and regions | [model_selection.py](social-backend/app/providers/llm/model_selection.py) |
| Judge and pixel validation | [image_judge.py](social-backend/app/social/ai/image_judge.py), [image_quality.py](social-backend/app/social/ai/image_quality.py) |
| Product cutout and inpaint | [product_scene.py](social-backend/app/social/ai/product_scene.py) |
| Exact platform composition | [compositor.py](social-backend/app/social/ai/compositor.py) |
| Durable bases, recipes and exports | [creative_sets.py](social-backend/app/social/creative_sets.py) |
| Planner approval and image requests | [content_plan_runs.py](social-backend/app/social/content_plan_runs.py), [planner_images.py](social-backend/app/social/planner_images.py) |

| Entry | Core path |
|-------|-----------|
| AI Studio artwork | `POST …/generate-creative-set` → `render_brand_creative_variants` |
| Direct create, including topic-only | `POST …/generate-image`, `mode=create` → `render_brand_creative` |
| Weekly planner image | `generate_planner_image` → `image_locked` → `generate_creative_set` → variants |
| Content-plan hero | `render_brand_creative` |
| Campaign draft image | `render_brand_creative` |
| Explore image ideas | `POST …/image-concepts` → `explore_concepts` (text-only suggestions) |
| Direct edit | `POST …/generate-image`, `mode=edit` + source URL → img2img only |

`render_creative` is the single-export wrapper around `render_creative_variants`. Topic-only creates still receive a default `CreativeSpec`; omitting `format` never bypasses art direction or composition. There is no pipeline version flag, shadow generation, or separate simple create route.

## 2. Single production create flow

```mermaid
flowchart TD
  IN[Brief, slide direction, caption context, brand, platform] --> SPEC[CreativeSpec and visual skill]
  SPEC --> AD[Brief-first art direction JSON]
  AD -->|Two failed attempts| FB[Brief-derived fallback and warning]
  AD --> CP[Compile positive and negative prompts]
  FB --> CP
  CP --> KIND{Product photo supplied?}
  KIND -->|Yes| CUT[Cut out real product once]
  CUT -->|No visible product| PF[PRODUCT_NOT_FOUND; no substitute]
  CUT --> PROD[Inpaint each candidate and restore original product pixels]
  KIND -->|No| GEN[Generate each candidate with compiled prompt]
  PROD --> VAL[Validate each candidate at base stage]
  GEN --> VAL
  VAL -->|Invalid| DROP[Discard candidate]
  VAL -->|Valid survivors| PICK[Judge only when multiple survivors]
  DROP --> ZERO{Any survivors?}
  ZERO -->|No| ERR[Fail before composition or base save]
  PICK --> BASE[Revalidate selected base]
  BASE --> SAVE[Persist base and recipe for creative sets]
  SAVE --> CMP[Compose exact platform exports]
  CMP --> OUT[Validate export in compositor and renderer]
  OUT --> UP[Revalidate creative-set upload, store, record usage, respond]
```

Stages remain `concept` → `generate` → `review` (multiple survivors) → `format` → `save`. Nested creative-set progress also reaches the planner worker callback and preserves its claim checks. Saving a reusable base may report `save` before platform formatting.

### Subject priority

1. An explicit slide direction defines that slide's subject.
2. Otherwise the user brief defines subject, action and environment.
3. Only when no brief exists does the approved caption become primary.

Skill routing, art direction, deterministic fallback and candidate judging follow this priority. Approved captions and brand metadata add context; they must not replace an explicit brief. Planner `topic` retains image direction followed by the plan brief and daily angle. Creative-set assembly preserves both `topic` and supplemental `brief`.

An explicit selected concept skips concept generation. Saved bases and recipes skip paid regeneration on export retries. `autoCopy` controls overlay copy, not whether image art direction runs.

## 3. Prompts and visual skills

`art_direct` returns `VisualConcept` JSON: `conceptType`, `subject`, `setting`, `medium`, `composition`, `lighting`, `palette`, `mood`, `avoid`, plus requested overlay copy. Two failed attempts produce `fallback_concept` and a user-visible warning, never a fixed generic office scene.

Visual skills preserve domain strategies for food, fitness, property, care, hiring, events, products, educational posts, thought leadership and quotes. The chosen skill follows slide/brief intent, with an industry fallback. Food plus opening-day language retains celebratory context.

`compile_image_prompt` places the concrete subject first, followed by setting, medium, user style, series look, framing, lighting, mood and appropriate palette. Photographs retain natural colour; illustrations and quotes can use brand colours. Headlines and logos are composed after generation rather than requested from the image model.

`build_negative_prompt` combines text/logo/artifact exclusions, medium-specific negatives, unrequested clichés, concept exclusions and style negations. Illustration is not rejected when requested.

`generate_post_image` is low-level transport. Production create callers pass `prompt_override` and `negative_prompt` from compilation. A missing override logs a warning; the compatibility fallback is for transport tests, not a second production create entry point.

## 4. Models and configuration

**Keep Stable Image Ultra as the default.** Do not switch models as part of this rollout; measure brief adherence first.

| Setting | Purpose |
|---------|---------|
| `BEDROCK_IMAGE_MODEL_ID` | Default `stability.stable-image-ultra-v1:1` |
| `BEDROCK_IMAGE_REGION` | Image model region; Stability normally `us-west-2` |
| `BEDROCK_REGION` | Text/art-direction model region |
| `BEDROCK_AWS_ACCESS_KEY_ID`, `BEDROCK_AWS_SECRET_ACCESS_KEY` | Bedrock credentials; existing AWS credential fallbacks remain supported |
| `BEDROCK_IMAGE_QUALITY` | Existing transport quality setting |
| `IMAGE_CANDIDATES` | Default 2, clamped to 1–4; carousel uses 1 per slide |
| `BEDROCK_VISION_MODEL_ID` | Optional vision judge/style model; heuristic judging remains available |
| `BEDROCK_IMAGE_SERVICES_REGION` | Product remove-background and inpaint, default `us-west-2` |
| Plan allowances | Existing `enforce_ai_image_limit` and creative-set quota reservations |

Stable Diffusion 3.5 Large remains supported. Stable Image Core is text-to-image only and returns `IMAGE_MODEL_NO_VARIATION` for edits. Nova Canvas and Titan Image Generator are retired and rejected. Optional backend request model headers remain supported; no new model selector is introduced.

Not used in production: `IMAGE_PIPELINE_VERSION`, shadow sampling or benchmark spending caps. Benchmarks and human labels are optional later work; no paid benchmark batch is part of implementation.

## 5. Product photo guarantees

`product_cutout` uses existing transparency or Stability background removal once before the candidate loop. An empty cutout raises `PRODUCT_NOT_FOUND`; the direct service exposes HTTP 422 with `stage=product`. Provider-service outages retain their provider error codes. Neither case silently substitutes a text-to-image approximation.

Each product candidate places the cutout on a transparent scene canvas, inpaints the environment with the compiled prompt and negatives, and pastes original product pixels back on top. Candidates pass the same base validation, judging, composition and export gates as other artwork.

## 6. Reliability, retries and usage

- Validate every candidate at `stage=base` before selection. Discard failed generation or invalid pixels. Zero survivors raise before judging, base saving or composition; retain the specific failure code.
- Revalidate the selected or reused base before composition.
- Validate final exports in the compositor and renderer. Creative sets validate again before uploading each platform export.
- Quality codes include `IMAGE_DECODE_FAILED`, `IMAGE_FULLY_TRANSPARENT`, `IMAGE_NEAR_BLACK` and `IMAGE_UNIFORM`. Single-image quality failures return HTTP 502 with `stage=base` or `stage=export`.
- Dark artwork with real detail remains allowed; low-visibility artwork can carry an advisory.
- Creative sets persist the validated base and exact prompt/copy/series recipe before platform composition. Retry the original `requestId` to recover exports without new paid base generation. An uncertain or failed attempt with no reusable base requires an explicit new-artwork request, not silent repayment.
- Product quota records successful base units, not each platform export. Provider metering separately records actual model attempts, including rejected output.
- Every planner peer must be a created draft with a current approval fingerprint. Excluded, unapproved, stale, scheduled and text-only peers do not join image generation. Explicit regeneration requires consent and a new request ID, even when an older image exists; retry preserves the original binding.

## 7. Composition and dimensions

The compositor retains centre-weighted fitting: limited cover crop, otherwise image-derived blurred fill; transparent artwork uses flat fill. Subject-aware product-bounding-box cropping remains optional, not part of this rollout.

Source of truth: `creative._SIZES` and `_DEFAULT_SIZES` in [creative.py](social-backend/app/social/ai/creative.py). Generation uses the nearest supported Stability aspect ratio; composition produces exact pixels.

| Format | Instagram | Facebook | LinkedIn | X |
|--------|-----------|----------|----------|---|
| post | 1080×1350 | 1080×1350 | 1200×1200 | 1600×900 |
| banner | fallback | 1200×630 | 1200×627 | 1600×900 |
| carousel | 1080×1350 | 1080×1350 | 1080×1080 | fallback |
| product | 1080×1350 | 1080×1350 | 1200×1200 | 1600×900 |

Defaults for unlisted platforms: post/quote/product 1080×1080, banner 1200×628, carousel 1080×1350, story 1080×1920. Pinterest post/product is 1000×1500; YouTube banner is 1280×720. Dimension support does not imply a publishing integration is available; creative-set publishing still rejects X.

## 8. API compatibility and edit mode

Endpoints and schemas are unchanged. `topic` is the brief; `caption` is context; `format` and `platform` select exact export sizes; `concept` selects an explicit concept; `productAssetId` refers to an owned workspace photo. Brand, logo and overlay flags retain existing behavior.

The legacy `size` field is retained but only affects the edit transport. Create dimensions come from platform/format defaults, even for topic-only requests. Edit with `sourceImageUrl` downloads the source and calls `generate_image_variation` using the refinement prompt; it does not enter the full compose pipeline.

## 9. Offline validation and operator checklist

Run tests from [social-backend](social-backend) so worker imports resolve. The autouse guard in [conftest.py](social-backend/tests/conftest.py) blocks real AWS SDK API calls and botocore HTTP transport, including metadata traffic. Provider tests use fake runtimes and storage; no live Bedrock or S3 access is needed.

Focused coverage: [test_image_unified.py](social-backend/tests/test_image_unified.py), [test_image_pipeline.py](social-backend/tests/test_image_pipeline.py), [test_creative.py](social-backend/tests/test_creative.py), [test_image_reliability.py](social-backend/tests/test_image_reliability.py), [test_creative_sets.py](social-backend/tests/test_creative_sets.py), and [test_planner_images.py](social-backend/tests/test_planner_images.py).

Before deployment:

- [ ] Verify configured Stable Image Ultra model access and image region in the deployment environment.
- [ ] Verify art-direction model and optional vision-model access in their regions.
- [ ] Verify product remove-background/inpaint access if product photos are enabled.
- [ ] Choose `IMAGE_CANDIDATES` deliberately; multiple candidates mean multiple provider attempts.
- [ ] Verify workspace image allowances, creative-set reservations and provider-usage reporting.
- [ ] Deploy API and planner workers together.
- [ ] Separately authorize staging visual checks: Studio artwork, planner artwork and topic-only direct create.
- [ ] Qualitatively compare subject, action and environment against the brief before considering model changes.

Live visual-quality checks are intentionally not performed by offline tests. Human-labelled benchmarks, paid batch scripts and subject-aware cropping remain optional follow-up work.