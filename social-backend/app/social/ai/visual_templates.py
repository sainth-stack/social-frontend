from typing import Literal

VisualTemplateId = Literal["brand-led", "product-spotlight", "editorial-still-life", "concept-illustration", "announcement", "quote-insight"]

VISUAL_TEMPLATES = (
    {"id": "brand-led", "name": "Brand-led", "description": "A considered visual shaped by your post and brand.", "direction": "Choose the medium and composition from the approved post and brand style. Use a specific relevant subject, not a generic business scene."},
    {"id": "product-spotlight", "name": "Product spotlight", "description": "Your actual product in a carefully styled setting.", "direction": "Keep the supplied product's identity, shape and proportions. Build a restrained premium setting around the real product. Do not invent a substitute product."},
    {"id": "editorial-still-life", "name": "Editorial still life", "description": "Relevant objects, thoughtful light and clear focus.", "direction": "Create a polished editorial still-life photograph using only objects meaningfully connected to the post. Use intentional lighting, material detail, visual hierarchy and uncluttered negative space."},
    {"id": "concept-illustration", "name": "Concept illustration", "description": "Explain the idea with a clear, original illustration.", "direction": "Express the post's central idea through a refined object-based or geometric illustration. Use a coherent visual metaphor without human figures, unnecessary decoration or generic stock symbols."},
    {"id": "announcement", "name": "Announcement", "description": "A focused composition for a launch or offer.", "direction": "Create a confident launch or announcement composition grounded in the actual offering. Use one focal subject and a restrained brand palette. Do not invent prices, offers, badges or calls to action. Leave text space only when requested."},
    {"id": "quote-insight", "name": "Quote / insight", "description": "A quiet visual foundation for one strong thought.", "direction": "Create a restrained editorial composition that supports the exact insight in the post. Use subtle relevant objects or abstract forms, strong hierarchy and calm space. Text is added separately only when explicitly requested."},
)


def visual_template(template_id: str) -> dict:
    for template in VISUAL_TEMPLATES:
        if template["id"] == template_id:
            return template
    raise ValueError("Unknown visual template")