const canvas = document.getElementById("renderCanvas");

// UI HIDE / UNHIDE FUNCTIONS WITH CANVAS FOCUS RESTORATION
function hideUI() {
    const uiLayer = document.getElementById("ui-layer");
    const showBtn = document.getElementById("ui-show-btn");
    uiLayer.classList.add("hidden");
    showBtn.classList.add("visible");
    if (canvas) {
        canvas.focus();
    }
}

function showUI() {
    const uiLayer = document.getElementById("ui-layer");
    const showBtn = document.getElementById("ui-show-btn");
    uiLayer.classList.remove("hidden");
    showBtn.classList.remove("visible");
    if (canvas) {
        canvas.focus();
    }
}

// DEVICE DETECTION FUNCTION
function getDeviceType() {
    const ua = navigator.userAgent;
    if (/(tablet|ipad|playbook|silk)|(android(?!.*mobi))/i.test(ua)) {
        return "tablet";
    }
    if (/Mobile|iP(hone|od)|Android|BlackBerry|IEMobile|Kindle|Silk-Accelerated|(hpw|web)OS|Opera M(obi|ini)/i.test(ua)) {
        return "mobile";
    }
    return "desktop";
}

// UPDATE UI INSTRUCTIONS AND APPLY DEVICE CSS CLASSES
function updateUIInstructions() {
    const instructionsDiv = document.getElementById("ui-instructions");
    const uiLayer = document.getElementById("ui-layer");
    const infoModal = document.getElementById("info-modal");
    const device = getDeviceType();

    if (device === "mobile" || device === "tablet") {
        uiLayer.classList.add("mobile-ui");
        uiLayer.classList.remove("desktop-ui");
        infoModal.classList.add("mobile-ui");
        infoModal.classList.remove("desktop-ui");

        instructionsDiv.innerHTML = `
            <p><strong>Velciet ar pirkstu pa kreisi vai pa labi</strong>, lai skatītos apkārt.</p>
            <p><strong>Velciet ar pirkstu uz augšu vai uz leju</strong>, lai pārvietotos.</p>
            <p><strong>Velkot ar diviem pirkstiem pa ekrānu</strong> variet skatīties uz visām pusēm.</p>
            <p>Pieejot klāt pie mākslas darba, redzēsiet papildus informāciju.</p>
        `;
    } else {
        uiLayer.classList.add("desktop-ui");
        uiLayer.classList.remove("mobile-ui");
        infoModal.classList.add("desktop-ui");
        infoModal.classList.remove("mobile-ui");

        instructionsDiv.innerHTML = `
            <p><strong>Spiežot un turot peles klikšķi</strong> var skatīties apkārt.</p>
            <p><strong>W, A, S, D</strong> vai <strong>bultas</strong>, lai staigātu.</p>
            <p><strong>Izmantojot peles ritenīti</strong> var pietuvināt kameru.</p>
            <p>Pieejot klāt pie mākslas darba, redzēsiet papildus informāciju.</p>
        `;
    }
}

window.addEventListener("DOMContentLoaded", updateUIInstructions);

const engine = new BABYLON.Engine(canvas, true);

// UI Modal Elements
const modal = document.getElementById("info-modal");
const modalTitle = document.getElementById("modal-title");
const modalArtist = document.getElementById("modal-artist");
const modalDesc = document.getElementById("modal-desc");

let activeArtwork = null;
const interactiveArtworks = [];
const wallMeshes = {};
const surfaceMaterials = {};
let groundMesh = null;
let ceilingMesh = null;
let roofMesh = null;
let courtyardGroup = null;
let updateLayout = null;
let camera = null;

// IN-MEMORY TEXTURE CACHE
const textureCache = {};

// PRELOAD IMAGE AND CREATE TEXTURE PROMISE
const preloadImageAndCreateTexture = (url, scene, targetWidth = 1024) => {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = url;
        img.onload = () => {
            const canvas = document.createElement("canvas");
            const aspectRatio = img.height / img.width;
            canvas.width = targetWidth;
            canvas.height = Math.round(targetWidth * aspectRatio);
            
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            const thumbTexture = new BABYLON.DynamicTexture(url + "_thumb", canvas, scene, false);
            thumbTexture.update();

            const thumbKey = url + "_thumb";
            textureCache[thumbKey] = thumbTexture;
            resolve(thumbTexture);
        };
        img.onerror = () => {
            const tex = new BABYLON.Texture(url, scene);
            textureCache[url + "_thumb"] = tex;
            resolve(tex);
        };
    });
};

const hideLoadingScreen = () => {
    const loadingScreen = document.getElementById("loading-screen");
    if (loadingScreen) {
        loadingScreen.style.opacity = "0";
        setTimeout(() => {
            loadingScreen.style.display = "none";
        }, 1500);
    }
};

let roomConfig = {
    width: 50,
    depth: 14,
    wallThickness: 0.5,
    wallHeight: 9.0,
    roofHeight: 4.0, 
    colors: {
        floor: "#575757",   
        ceiling: "#ffffff",
        roof: "#9e3434",     
        north: "#9e3434",
        south: "#d0e4f7",   
        east: "#9e3434",
        west: "#9e3434"
    },
    textures: {
        floor: null,
        ceiling: null,
        north: null,
        south: null, 
        east: null,
        west: null
    }
};

const showArtworkInfo = (artMesh) => {
    if (!artMesh || !artMesh.metadata) return;
    activeArtwork = artMesh;
    
    modalTitle.textContent = artMesh.metadata.title;
    modalArtist.textContent = artMesh.metadata.artist;
    modalDesc.textContent = artMesh.metadata.description;
    
    modal.classList.add("active");
};

const hideArtworkInfo = () => {
    modal.classList.remove("active");
    activeArtwork = null;
};

// DYNAMIC ARTWORK BINDING & FULL IMAGE PRELOADING SYSTEM
const loadArtworksFromDatabase = async (scene) => {
    const loadingStatus = document.getElementById("loading-status");
    try {
        const url = './Gleznas.json';
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const artworksData = await response.json();
        let loadedCount = 0;
        const totalImages = artworksData.filter(d => d.imageUrl).length;

        if (loadingStatus) {
            loadingStatus.textContent = `Ielādē mākslas darbus (0 / ${totalImages})...`;
        }

        // Array of promises for preloading all network images fully
        const imagePromises = artworksData.map(async (data) => {
            const art = BABYLON.MeshBuilder.CreatePlane(data.name, {
                width: data.width, 
                height: data.height
            }, scene);
            
            const artMat = new BABYLON.StandardMaterial(data.name + "Mat", scene);
            artMat.emissiveColor = new BABYLON.Color3(0.1, 0.1, 0.1);
            artMat.specularColor = new BABYLON.Color3(0, 0, 0);
            artMat.backFaceCulling = false;
            art.material = artMat;

            art.metadata = {
                title: data.title,
                artist: data.artist,
                description: data.description,
                wallId: data.wallId,
                relativeOffset: data.relativeOffset,
                heightY: data.heightY,
                triggerDistance: 5.0,
                imageUrl: data.imageUrl, 
                isLoaded: false
            };

            interactiveArtworks.push(art);

            if (data.imageUrl) {
                const tex = await preloadImageAndCreateTexture(data.imageUrl, scene);
                art.material.diffuseTexture = tex;
                art.metadata.isLoaded = true;

                loadedCount++;
                if (loadingStatus) {
                    loadingStatus.textContent = `Ielādē mākslas darbus (${loadedCount} / ${totalImages})...`;
                }
            }
        });

        // Wait until every single image is fully fetched and loaded over the network
        await Promise.all(imagePromises);

        if (typeof updateLayout === "function") {
            updateLayout();
        }

        hideLoadingScreen();
    } catch (error) {
        console.error("Failed to load artworks from database:", error);
        hideLoadingScreen(); 
    }
};

const createScene = function () {
    const scene = new BABYLON.Scene(engine);
    scene.clearColor = new BABYLON.Color3(0.7, 0.85, 1.0);

    window.setSurfaceColor = (surface, hexColor) => {
        if (surfaceMaterials[surface]) {
            surfaceMaterials[surface].diffuseColor = BABYLON.Color3.FromHexString(hexColor);
            roomConfig.colors[surface] = hexColor;
        }
    };

    // 1. SKYBOX ENVIRONMENT
    const skybox = BABYLON.MeshBuilder.CreateBox("skyBox", { size: 500.0 }, scene);
    const skyboxMaterial = new BABYLON.StandardMaterial("skyBoxMat", scene);
    skyboxMaterial.backFaceCulling = false;
    
    skyboxMaterial.reflectionTexture = new BABYLON.CubeTexture(
        "", 
        scene, 
        undefined, 
        undefined, 
        [
            "https://i.postimg.cc/8CDPTx5q/px.png", 
            "https://i.postimg.cc/VkXkQzfY/py.png", 
            "https://i.postimg.cc/bv8Nq4rj/pz.png", 
            "https://i.postimg.cc/wjDj89qY/nx.png", 
            "https://i.postimg.cc/NjRjqQsq/ny.png", 
            "https://i.postimg.cc/JzjzVRrM/nz.png"
        ]
    );
    skyboxMaterial.reflectionTexture.coordinatesMode = BABYLON.Texture.SKYBOX_MODE;
    skyboxMaterial.diffuseColor = new BABYLON.Color3(0, 0, 0);
    skyboxMaterial.specularColor = new BABYLON.Color3(0, 0, 0);
    skybox.material = skyboxMaterial;

    // 2. LIGHTING
    const ambientLight = new BABYLON.HemisphericLight("ambientLight", new BABYLON.Vector3(0, 1, 0), scene);
    ambientLight.intensity = 1.0;
    
    const sunLight = new BABYLON.DirectionalLight("sunLight", new BABYLON.Vector3(-0.4, -0.8, -0.6), scene);
    sunLight.intensity = 0.9;

    // 3. PHYSICS & GRAVITY
    scene.gravity = new BABYLON.Vector3(0, -0.05, 0); 
    scene.collisionsEnabled = true; 

    // 4. FIRST-PERSON CAMERA & SMOOTH ZOOM
    const minFov = 0.25; 
    const maxFov = 1.30; 
    const zoomSensitivity = 0.0015;
    let targetFov = maxFov;

    camera = new BABYLON.UniversalCamera("visitorCamera", new BABYLON.Vector3(8, 1.6, -2), scene);
    camera.attachControl(canvas, true);
    
    camera.fov = maxFov;
    camera.applyGravity = true;
    camera.checkCollisions = true;
    camera.minZ = 0.05; 
    camera.ellipsoid = new BABYLON.Vector3(0.5, 0.8, 0.5); 
    camera.speed = 0.12; 
    
    camera.keysUp.push(87);    
    camera.keysDown.push(83);  
    camera.keysLeft.push(65);  
    camera.keysRight.push(68); 

    scene.onPointerObservable.add((pointerInfo) => {
        if (pointerInfo.type === BABYLON.PointerEventTypes.POINTERWHEEL) {
            const event = pointerInfo.event;
            const delta = event.deltaY;
            
            targetFov += delta * zoomSensitivity;
            targetFov = Math.max(minFov, Math.min(maxFov, targetFov));
        }
    });

    // 5. EXHIBITION HALL FLOOR & CEILING
    groundMesh = BABYLON.MeshBuilder.CreateGround("floor", {width: roomConfig.width, height: roomConfig.depth}, scene);
    groundMesh.checkCollisions = true; 
    
    const groundMat = new BABYLON.StandardMaterial("floorMat", scene);
    groundMat.diffuseColor = BABYLON.Color3.FromHexString(roomConfig.colors.floor);
    groundMat.specularColor = new BABYLON.Color3(0.25, 0.25, 0.25);
    groundMat.specularPower = 16;
    groundMesh.material = groundMat;
    surfaceMaterials.floor = groundMat;

    ceilingMesh = BABYLON.MeshBuilder.CreateGround("ceiling", {width: roomConfig.width, height: roomConfig.depth}, scene);
    ceilingMesh.rotation.x = Math.PI; 
    ceilingMesh.checkCollisions = true;

    const ceilingMat = new BABYLON.StandardMaterial("ceilingMat", scene);
    ceilingMat.diffuseColor = BABYLON.Color3.FromHexString(roomConfig.colors.ceiling);
    ceilingMesh.material = ceilingMat;
    surfaceMaterials.ceiling = ceilingMat;

    const createRoof = () => {
        const hw = roomConfig.width / 2;
        const hd = roomConfig.depth / 2;
        const overhang = 0.3;

        const shape = [
            new BABYLON.Vector3(-hw - overhang, 0, 0),
            new BABYLON.Vector3(0, roomConfig.roofHeight, 0),
            new BABYLON.Vector3(hw + overhang, 0, 0)
        ];

        const path = [
            new BABYLON.Vector3(0, 0, -hd - overhang),
            new BABYLON.Vector3(0, 0, hd + overhang)
        ];

        roofMesh = BABYLON.MeshBuilder.ExtrudeShape("roof", {
            shape: shape,
            path: path,
            cap: BABYLON.Mesh.CAP_ALL,
            updatable: true
        }, scene);

        const roofMat = new BABYLON.StandardMaterial("roofMat", scene);
        const baseColor = BABYLON.Color3.FromHexString(roomConfig.colors.north);
        roofMat.diffuseColor = baseColor;
        roofMat.emissiveColor = baseColor.scale(0.5); 
        roofMat.specularColor = new BABYLON.Color3(0.2, 0.2, 0.2);
        roofMat.backFaceCulling = true; 
        roofMesh.material = roofMat;
        surfaceMaterials.roof = roofMat;
    };

    createRoof();

    // MidFloor Materials: Top is gray (#575757), Bottom is black (#141313)
    const midFloorTopMat = new BABYLON.StandardMaterial("midFloorTopMat", scene);
    midFloorTopMat.diffuseColor = BABYLON.Color3.FromHexString("#575757");
    midFloorTopMat.backFaceCulling = false;
    midFloorTopMat.specularColor = new BABYLON.Color3(0, 0, 0);

    const midFloorBottomMat = new BABYLON.StandardMaterial("midFloorBottomMat", scene);
    midFloorBottomMat.diffuseColor = BABYLON.Color3.FromHexString("#141313");
    midFloorBottomMat.backFaceCulling = false;

    const stairWallMat = new BABYLON.StandardMaterial("stairWallMat", scene);
    stairWallMat.diffuseColor = BABYLON.Color3.FromHexString(roomConfig.colors.floor);

    const midFloorGroup = new BABYLON.TransformNode("midFloorGroup", scene);
    const halfW = roomConfig.width / 2; 
    const halfD = roomConfig.depth / 2; 
    const wallOffset = roomConfig.wallThickness / 2; 

    const innerMinZ = -halfD + wallOffset; 
    const innerMaxZ = halfD - wallOffset;   
    const exactMidDepth = innerMaxZ - innerMinZ; 
    const midCenterZ = (innerMinZ + innerMaxZ) / 2; 

    const leftWidth = 10;
    // Left Top Surface (Gray)
    const midFloorLeftTop = BABYLON.MeshBuilder.CreateGround("midFloorLeftTop", {width: leftWidth, height: exactMidDepth}, scene);
    midFloorLeftTop.position.set(-halfW + leftWidth / 2, 4.5, midCenterZ);
    midFloorLeftTop.checkCollisions = true;
    midFloorLeftTop.material = midFloorTopMat;
    midFloorLeftTop.parent = midFloorGroup;
    // Left Bottom Surface (Black when looking up)
    const midFloorLeftBottom = BABYLON.MeshBuilder.CreateGround("midFloorLeftBottom", {width: leftWidth, height: exactMidDepth}, scene);
    midFloorLeftBottom.position.set(-halfW + leftWidth / 2, 4.49, midCenterZ);
    midFloorLeftBottom.rotation.x = Math.PI;
    midFloorLeftBottom.checkCollisions = false;
    midFloorLeftBottom.material = midFloorBottomMat;
    midFloorLeftBottom.parent = midFloorGroup;

    const rightWidth = 30;
    // Right Top Surface (Gray)
    const midFloorRightTop = BABYLON.MeshBuilder.CreateGround("midFloorRightTop", {width: rightWidth, height: exactMidDepth}, scene);
    midFloorRightTop.position.set(-5 + rightWidth / 2, 4.5, midCenterZ);
    midFloorRightTop.checkCollisions = true;
    midFloorRightTop.material = midFloorTopMat;
    midFloorRightTop.parent = midFloorGroup;
    // Right Bottom Surface (Black when looking up)
    const midFloorRightBottom = BABYLON.MeshBuilder.CreateGround("midFloorRightBottom", {width: rightWidth, height: exactMidDepth}, scene);
    midFloorRightBottom.position.set(-5 + rightWidth / 2, 4.49, midCenterZ);
    midFloorRightBottom.rotation.x = Math.PI;
    midFloorRightBottom.checkCollisions = false;
    midFloorRightBottom.material = midFloorBottomMat;
    midFloorRightBottom.parent = midFloorGroup;

    const northWidth = 10;
    const stairMeetingZ = -4.3; 
    const northDepth = innerMaxZ - stairMeetingZ;
    // North Top Surface (Gray)
    const midFloorNorthTop = BABYLON.MeshBuilder.CreateGround("midFloorNorthTop", {width: northWidth, height: northDepth}, scene);
    midFloorNorthTop.position.set(-10, 4.5, stairMeetingZ + northDepth / 2);
    midFloorNorthTop.checkCollisions = true;
    midFloorNorthTop.material = midFloorTopMat;
    midFloorNorthTop.parent = midFloorGroup;
    // North Bottom Surface (Black when looking up)
    const midFloorNorthBottom = BABYLON.MeshBuilder.CreateGround("midFloorNorthBottom", {width: northWidth, height: northDepth}, scene);
    midFloorNorthBottom.position.set(-10, 4.49, stairMeetingZ + northDepth / 2);
    midFloorNorthBottom.rotation.x = Math.PI;
    midFloorNorthBottom.checkCollisions = false;
    midFloorNorthBottom.material = midFloorBottomMat;
    midFloorNorthBottom.parent = midFloorGroup;

    const midFloorConnectorRail = BABYLON.MeshBuilder.CreateBox("midFloorConnectorRail", {width: 2.2, height: 1.1, depth: 0.15}, scene);
    midFloorConnectorRail.position.set(-5.07, 3.93 + 1.1, -5.4);
    midFloorConnectorRail.rotation.y = Math.PI / 2;
    midFloorConnectorRail.material = stairWallMat;
    midFloorConnectorRail.checkCollisions = true;
    midFloorConnectorRail.parent = midFloorGroup;
    
    const StaircaseBack = BABYLON.MeshBuilder.CreateBox("StaircaseBack", {width: 2.2, height: 4.7, depth: 0.15}, scene);
    StaircaseBack.position.set(-16.07, 1.03 + 1.1, -5.4);
    StaircaseBack.rotation.y = Math.PI / 2;
    StaircaseBack.material = stairWallMat;
    StaircaseBack.checkCollisions = true;
    StaircaseBack.parent = midFloorGroup;

    // Gallery Perimeter Walls
    wallMeshes.north = BABYLON.MeshBuilder.CreateBox("wallNorth", {width: roomConfig.width, height: roomConfig.wallHeight, depth: roomConfig.wallThickness}, scene);
    wallMeshes.east  = BABYLON.MeshBuilder.CreateBox("wallEast",  {width: roomConfig.wallThickness, height: roomConfig.wallHeight, depth: roomConfig.depth}, scene);
    wallMeshes.west  = BABYLON.MeshBuilder.CreateBox("wallWest",  {width: roomConfig.wallThickness, height: roomConfig.wallHeight, depth: roomConfig.depth}, scene);

    ["north", "east", "west"].forEach(wallId => {
        const wall = wallMeshes[wallId];
        wall.checkCollisions = true;
        
        const mat = new BABYLON.StandardMaterial(`wallMat_${wallId}`, scene);
        mat.diffuseColor = BABYLON.Color3.FromHexString(roomConfig.colors[wallId] || "#575757");
        mat.specularColor = new BABYLON.Color3(0, 0, 0);

        wall.material = mat;
        surfaceMaterials[wallId] = mat;
    });

    // FIXED GLASS WALL WITH UNIFIED BLENDING AND OPEN DOORWAY
    const entranceX = 8;
    const doorWidth = 3.2;
    const doorHeight = 3.2;
    const doorMinX = entranceX - doorWidth / 2; 
    const doorMaxX = entranceX + doorWidth / 2; 
    const glassLeftWidth = doorMinX - (-halfW); 
    const rightGlassWidth = halfW - doorMaxX;  

    const glassMat = new BABYLON.StandardMaterial("wallMat_south", scene);
    glassMat.diffuseColor = BABYLON.Color3.FromHexString(roomConfig.colors.south || "#d0e4f7");
    glassMat.alpha = 0.28;
    glassMat.specularPower = 128;
    glassMat.specularColor = new BABYLON.Color3(1, 1, 1);
    glassMat.needDepthPrePass = true;
    surfaceMaterials.south = glassMat;

    const wallSouthGroup = new BABYLON.TransformNode("wallSouthGroup", scene);

    const southLeft = BABYLON.MeshBuilder.CreateBox("wallSouthLeft", {width: glassLeftWidth, height: roomConfig.wallHeight, depth: roomConfig.wallThickness}, scene);
    southLeft.position.set(-halfW + glassLeftWidth / 2, 0, 0);
    southLeft.material = glassMat;
    southLeft.checkCollisions = true;
    southLeft.parent = wallSouthGroup;

    const southRight = BABYLON.MeshBuilder.CreateBox("wallSouthRight", {width: rightGlassWidth, height: roomConfig.wallHeight, depth: roomConfig.wallThickness}, scene);
    southRight.position.set(halfW - rightGlassWidth / 2, 0, 0);
    southRight.material = glassMat;
    southRight.checkCollisions = true;
    southRight.parent = wallSouthGroup;

    const transomHeight = roomConfig.wallHeight - doorHeight;
    if (transomHeight > 0) {
        const southTop = BABYLON.MeshBuilder.CreateBox("wallSouthTop", {width: doorWidth, height: transomHeight, depth: roomConfig.wallThickness}, scene);
        southTop.position.set(entranceX, doorHeight + transomHeight / 2 - roomConfig.wallHeight / 2, 0);
        southTop.material = glassMat;
        southTop.checkCollisions = true;
        southTop.parent = wallSouthGroup;
    }

    const mergedSouthGlass = BABYLON.Mesh.MergeMeshes([southLeft, southRight, ...(transomHeight > 0 ? [wallSouthGroup.getChildren()[2]] : [])], true, true, undefined, false, true);
    if (mergedSouthGlass) {
        mergedSouthGlass.material = glassMat;
        mergedSouthGlass.checkCollisions = true;
        mergedSouthGlass.parent = wallSouthGroup;
    }

    wallMeshes.south = wallSouthGroup;

    // STRUCTURAL MULLIONS & FRAMING
    const mullionMat = new BABYLON.StandardMaterial("mullionMat", scene);
    mullionMat.diffuseColor = new BABYLON.Color3(0.15, 0.15, 0.18);

    for (let x = -24; x <= 24; x += 4) {
        if (x > doorMinX && x < doorMaxX) {
            if (transomHeight > 0) {
                const mullionTop = BABYLON.MeshBuilder.CreateBox(`mullion_${x}_top`, {width: 0.12, height: transomHeight, depth: 0.55}, scene);
                mullionTop.position.set(x, doorHeight + transomHeight / 2, -roomConfig.depth / 2);
                mullionTop.material = mullionMat;
                mullionTop.checkCollisions = true;
            }
        } else {
            const mullion = BABYLON.MeshBuilder.CreateBox(`mullion_${x}`, {width: 0.12, height: roomConfig.wallHeight, depth: 0.55}, scene);
            mullion.position.set(x, roomConfig.wallHeight / 2, -roomConfig.depth / 2);
            mullion.material = mullionMat;
            mullion.checkCollisions = true;
        }
    }

    const horizontalMullion = BABYLON.MeshBuilder.CreateBox("horizontalMullion", {
        width: roomConfig.width, 
        height: 0.18, 
        depth: 0.55
    }, scene);
    horizontalMullion.position.set(0, 4.5, -roomConfig.depth / 2);
    horizontalMullion.material = mullionMat;
    horizontalMullion.checkCollisions = true;

    // Added Black Horizontal Mullion at the Top of the South Glass Wall
    const horizontalMullionTop = BABYLON.MeshBuilder.CreateBox("horizontalMullionTop", {
        width: roomConfig.width, 
        height: 0.18, 
        depth: 0.55
    }, scene);
    horizontalMullionTop.position.set(0, roomConfig.wallHeight - 0.09, -roomConfig.depth / 2);
    horizontalMullionTop.material = mullionMat;
    horizontalMullionTop.checkCollisions = true;

    // Split Bottom Black Horizontal Mullions for Each Side of the Doorway
    const leftBottomMullionWidth = doorMinX - (-halfW);
    const rightBottomMullionWidth = halfW - doorMaxX;

    const horizontalMullionBottomLeft = BABYLON.MeshBuilder.CreateBox("horizontalMullionBottomLeft", {
        width: leftBottomMullionWidth, 
        height: 0.18, 
        depth: 0.55
    }, scene);
    horizontalMullionBottomLeft.position.set(-halfW + leftBottomMullionWidth / 2, 0.09, -roomConfig.depth / 2);
    horizontalMullionBottomLeft.material = mullionMat;
    horizontalMullionBottomLeft.checkCollisions = true;

    const horizontalMullionBottomRight = BABYLON.MeshBuilder.CreateBox("horizontalMullionBottomRight", {
        width: rightBottomMullionWidth, 
        height: 0.18, 
        depth: 0.55
    }, scene);
    horizontalMullionBottomRight.position.set(halfW - rightBottomMullionWidth / 2, 0.09, -roomConfig.depth / 2);
    horizontalMullionBottomRight.material = mullionMat;
    horizontalMullionBottomRight.checkCollisions = true;

    // Vertical End Pillars for the South Glass Wall Frame
    const pillarLeft = BABYLON.MeshBuilder.CreateBox("pillarLeft", {width: 0.49, height: roomConfig.wallHeight, depth: 0.55}, scene);
    pillarLeft.position.set(-halfW, roomConfig.wallHeight / 2, -roomConfig.depth / 2);
    pillarLeft.material = mullionMat;
    pillarLeft.checkCollisions = true;

    const pillarRight = BABYLON.MeshBuilder.CreateBox("pillarRight", {width: 0.49, height: roomConfig.wallHeight, depth: 0.55}, scene);
    pillarRight.position.set(halfW, roomConfig.wallHeight / 2, -roomConfig.depth / 2);
    pillarRight.material = mullionMat;
    pillarRight.checkCollisions = true;

    const entranceZ = -roomConfig.depth / 2;
    const doorFrameLeft = BABYLON.MeshBuilder.CreateBox("doorFrameLeft", {width: 0.15, height: doorHeight, depth: 0.6}, scene);
    doorFrameLeft.position.set(doorMinX, doorHeight / 2, entranceZ);
    doorFrameLeft.material = mullionMat;

    const doorFrameRight = BABYLON.MeshBuilder.CreateBox("doorFrameRight", {width: 0.15, height: doorHeight, depth: 0.6}, scene);
    doorFrameRight.position.set(doorMaxX, doorHeight / 2, entranceZ);
    doorFrameRight.material = mullionMat;

    const doorFrameTop = BABYLON.MeshBuilder.CreateBox("doorFrameTop", {width: doorWidth + 0.15, height: 0.15, depth: 0.6}, scene);
    doorFrameTop.position.set(entranceX, doorHeight, entranceZ);
    doorFrameTop.material = mullionMat;

    const entranceMat = BABYLON.MeshBuilder.CreateGround("entranceMat", {width: doorWidth, height: 2.2}, scene);
    entranceMat.position.set(entranceX, 0.01, entranceZ);
    const matMaterial = new BABYLON.StandardMaterial("matMaterial", scene);
    matMaterial.diffuseColor = new BABYLON.Color3(0.2, 0.2, 0.2);
    entranceMat.material = matMaterial;

    // STAIRCASE
    const createStaircase = () => {
        const staircaseGroup = new BABYLON.TransformNode("staircaseGroup", scene);
        staircaseGroup.position.set(-10, 0, -5.4); 
        staircaseGroup.rotation.y = Math.PI;

        const stairMat = new BABYLON.StandardMaterial("stairMat", scene);
        stairMat.diffuseColor = BABYLON.Color3.FromHexString(roomConfig.colors.floor);
        stairMat.specularColor = new BABYLON.Color3(0, 0, 0);

        const totalHeight = 4.5; 
        const flightLength = 10;
        const stepCount = 20;
        const stepWidth = flightLength / stepCount;
        const stepHeight = totalHeight / stepCount;
        
        const stairDepth = 2.2;
        const railingThickness = 0.15;
        const railHeightAboveStairs = 1.1; 

        const stairOuterBox = BABYLON.MeshBuilder.CreateBox("stairOuterBox", {width: flightLength + 0.5, height: 0.2, depth: stairDepth + 0.2}, scene);
        stairOuterBox.position.set(0, 0.1, 0);
        stairOuterBox.material = stairMat;
        stairOuterBox.parent = staircaseGroup;

        const extendedRailLength = flightLength + 1.2;

        const railSouth = BABYLON.MeshBuilder.CreateBox("railSouth", {width: extendedRailLength, height: totalHeight + railHeightAboveStairs, depth: railingThickness}, scene);
        railSouth.position.set(0.6, (totalHeight + railHeightAboveStairs) / 2, -stairDepth / 2 - railingThickness / 2);
        railSouth.material = stairWallMat;
        railSouth.checkCollisions = true;
        railSouth.parent = staircaseGroup;

        const railNorth = BABYLON.MeshBuilder.CreateBox("railNorth", {width: extendedRailLength, height: totalHeight + railHeightAboveStairs, depth: railingThickness}, scene);
        railNorth.position.set(0.6, (totalHeight + railHeightAboveStairs) / 2, stairDepth / 2 + railingThickness / 2);
        railNorth.material = stairWallMat;
        railNorth.checkCollisions = true;
        railNorth.parent = staircaseGroup;

        for (let i = 0; i < stepCount; i++) {
            const stepUp = BABYLON.MeshBuilder.CreateBox(`stepUp_${i}`, {width: stepWidth, height: stepHeight, depth: stairDepth}, scene);
            const posX = -flightLength / 2 + (i + 0.5) * stepWidth;
            const posY = (i + 0.5) * stepHeight;
            stepUp.position.set(posX, posY, 0);
            stepUp.material = stairMat;
            stepUp.checkCollisions = false; 
            stepUp.parent = staircaseGroup;
        }

        const rampLengthHypotenuse = Math.sqrt(flightLength * flightLength + totalHeight * totalHeight);
        const stairRamp = BABYLON.MeshBuilder.CreateBox("stairRamp", {width: flightLength, height: 0.2, depth: stairDepth - 0.1}, scene);
        stairRamp.scaling.x = rampLengthHypotenuse / flightLength;
        const angle = Math.atan2(totalHeight, flightLength);
        stairRamp.rotation.z = angle; 
        stairRamp.position.set(0, totalHeight / 2, 0);
        stairRamp.isVisible = false;       
        stairRamp.checkCollisions = true;  
        stairRamp.parent = staircaseGroup;
    };

    createStaircase();

    // 3D BEVELED "ADATU FABRIKA" SIGNAGE SYSTEM
    const letterPaths = {
        'A': [
            [new BABYLON.Vector3(-0.35, 0, 0), new BABYLON.Vector3(0, 1.2, 0)],
            [new BABYLON.Vector3(0, 1.2, 0), new BABYLON.Vector3(0.35, 0, 0)],
            [new BABYLON.Vector3(-0.2, 0.5, 0), new BABYLON.Vector3(0.2, 0.5, 0)]
        ],
        'D': [
            [new BABYLON.Vector3(-0.3, 0, 0), new BABYLON.Vector3(-0.3, 1.2, 0)],
            [new BABYLON.Vector3(-0.34, 1.2, 0), new BABYLON.Vector3(0.1, 1.2, 0), new BABYLON.Vector3(0.3, 0.9, 0), new BABYLON.Vector3(0.3, 0.3, 0), new BABYLON.Vector3(0.1, 0, 0), new BABYLON.Vector3(-0.34, 0, 0)]
        ],
        'T': [
            [new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0, 1.2, 0)],
            [new BABYLON.Vector3(-0.35, 1.2, 0), new BABYLON.Vector3(0.35, 1.2, 0)]
        ],
        'U': [
            [new BABYLON.Vector3(-0.3, 0.22, 0), new BABYLON.Vector3(-0.3, 1.2, 0)],
            [new BABYLON.Vector3(-0.32, 0.25, 0), new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0.32, 0.25, 0)],
            [new BABYLON.Vector3(0.3, 0.22, 0), new BABYLON.Vector3(0.3, 1.2, 0)]
        ],
        'F': [
            [new BABYLON.Vector3(-0.3, 0, 0), new BABYLON.Vector3(-0.3, 1.2, 0)],
            [new BABYLON.Vector3(-0.34, 1.2, 0), new BABYLON.Vector3(0.3, 1.2, 0)],
            [new BABYLON.Vector3(-0.3, 0.6, 0), new BABYLON.Vector3(0.15, 0.6, 0)]
        ],
        'B': [
            [new BABYLON.Vector3(-0.3, 0, 0), new BABYLON.Vector3(-0.3, 1.2, 0)],
            [new BABYLON.Vector3(-0.34, 1.2, 0), new BABYLON.Vector3(0.2, 1.2, 0), new BABYLON.Vector3(0.3, 0.9, 0), new BABYLON.Vector3(0.2, 0.6, 0), new BABYLON.Vector3(-0.3, 0.6, 0)],
            [new BABYLON.Vector3(-0.3, 0.6, 0), new BABYLON.Vector3(0.25, 0.6, 0), new BABYLON.Vector3(0.3, 0.3, 0), new BABYLON.Vector3(0.2, 0, 0), new BABYLON.Vector3(-0.34, 0, 0)]
        ],
        'R': [
            [new BABYLON.Vector3(-0.3, 0, 0), new BABYLON.Vector3(-0.3, 1.2, 0)],
            [new BABYLON.Vector3(-0.34, 1.2, 0), new BABYLON.Vector3(0.2, 1.2, 0), new BABYLON.Vector3(0.3, 0.9, 0), new BABYLON.Vector3(0.2, 0.6, 0), new BABYLON.Vector3(-0.3, 0.6, 0)],
            [new BABYLON.Vector3(-0.3, 0.6, 0), new BABYLON.Vector3(0.3, 0, 0)]
        ],
        'I': [
            [new BABYLON.Vector3(0, 0, 0), new BABYLON.Vector3(0, 1.2, 0)],
            [new BABYLON.Vector3(-0.2, 1.2, 0), new BABYLON.Vector3(0.2, 1.2, 0)],
            [new BABYLON.Vector3(-0.2, 0, 0), new BABYLON.Vector3(0.2, 0, 0)]
        ],
        'K': [
            [new BABYLON.Vector3(-0.3, 0, 0), new BABYLON.Vector3(-0.3, 1.2, 0)],
            [new BABYLON.Vector3(-0.3, 0.6, 0), new BABYLON.Vector3(0.3, 0, 0)],
            [new BABYLON.Vector3(-0.3, 0.6, 0), new BABYLON.Vector3(0.3, 1.2, 0)]
        ]
    };

    const createWord3D = (text, signPos, scale = 1.0) => {
        const wordGroup = new BABYLON.TransformNode("word_" + text, scene);
        wordGroup.position = signPos;
        
        const letterMat = new BABYLON.StandardMaterial("WhiteLetterMat", scene);
        letterMat.diffuseColor = new BABYLON.Color3(61, 61, 61);
        letterMat.specularColor = new BABYLON.Color3(1, 1, 1);
        letterMat.specularPower = 64;

        const bevelShape = [
            new BABYLON.Vector3(0, -0.05, 0),
            new BABYLON.Vector3(0.05, -0.05, 0),
            new BABYLON.Vector3(0.07, 0, 0),
            new BABYLON.Vector3(0.05, 0.05, 0),
            new BABYLON.Vector3(0, 0.05, 0)
        ];

        const spacing = 0.8 * scale;
        const approxTotalWidth = text.length * spacing * 0.5;
        let currentX = -approxTotalWidth;

        for (let i = 0; i < text.length; i++) {
            const char = text[i];
            if (char === ' ') {
                currentX += spacing * 0.7;
                continue;
            }

            const paths = letterPaths[char];
            if (paths) {
                const letterNode = new BABYLON.TransformNode("char_" + char + "_" + i, scene);
                letterNode.parent = wordGroup;

                paths.forEach((path, pIdx) => {
                    const scaledPath = path.map(v => new BABYLON.Vector3(v.x * scale, v.y * scale, v.z * scale));
                    try {
                        const stroke = BABYLON.MeshBuilder.ExtrudeShape(`stroke_${i}_${pIdx}`, {
                            shape: bevelShape,
                            path: scaledPath,
                            cap: BABYLON.Mesh.CAP_ALL,
                            updatable: false
                        }, scene);
                        stroke.material = letterMat;
                        stroke.parent = letterNode;
                    } catch (e) {
                        console.error("Error extruding character:", char, e);
                    }
                });

                letterNode.position.set(currentX, 0, 0);
            }
            currentX += spacing;
        }
        return wordGroup;
    };

    const signPosition = new BABYLON.Vector3(0, 10.0, -7.06);
    createWord3D("ADATU FABRIKA", signPosition, 1.2);

    // OUTSIDE COURTYARD AREA WITH GRASS PATCH
    const createCourtyard = () => {
        courtyardGroup = new BABYLON.TransformNode("courtyardGroup", scene);

        const courtyardWidth = 60;
        const courtyardDepth = 35;
        const courtyardCenterZ = -roomConfig.depth / 2 - courtyardDepth / 2;

        const slabTileSizeX = 6;
        const slabTileSizeZ = 5;
        const slabMat = new BABYLON.StandardMaterial("slabMat", scene);
        slabMat.diffuseColor = new BABYLON.Color3(0.72, 0.74, 0.76); 
        
        const slabBorderMat = new BABYLON.StandardMaterial("slabBorderMat", scene);
        slabBorderMat.diffuseColor = new BABYLON.Color3(0.45, 0.47, 0.5);

        const courtyardBase = BABYLON.MeshBuilder.CreateGround("courtyardBase", {width: courtyardWidth, height: courtyardDepth}, scene);
        courtyardBase.position.set(0, -0.02, courtyardCenterZ);
        courtyardBase.material = slabBorderMat;
        courtyardBase.parent = courtyardGroup;

        for (let x = -courtyardWidth / 2 + slabTileSizeX / 2; x < courtyardWidth / 2; x += slabTileSizeX) {
            for (let z = courtyardCenterZ - courtyardDepth / 2 + slabTileSizeZ / 2; z < courtyardCenterZ + courtyardDepth / 2; z += slabTileSizeZ) {
                const slab = BABYLON.MeshBuilder.CreateBox(`slab_${x}_${z}`, {width: slabTileSizeX - 0.1, height: 0.05, depth: slabTileSizeZ - 0.1}, scene);
                slab.position.set(x, -0.01, z);
                slab.material = slabMat;
                slab.checkCollisions = true;
                slab.parent = courtyardGroup;
            }
        }

        const grassMat = new BABYLON.StandardMaterial("grassMat", scene);
        grassMat.diffuseColor = new BABYLON.Color3(0.28, 0.52, 0.22); 
        grassMat.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05); 

        const grassPatch = BABYLON.MeshBuilder.CreateBox("grassPatch", {
            width: courtyardWidth, 
            height: 0.07,              
            depth: 23.0                 
        }, scene);
        grassPatch.position.set(0, 0.0, courtyardCenterZ - 14.0);
        grassPatch.material = grassMat;
        grassPatch.checkCollisions = true;
        grassPatch.parent = courtyardGroup;

        const wallHeight = 4.0;
        const wallThickness = 0.8;
        const courtyardBackZ = courtyardCenterZ - courtyardDepth / 2;

        const courtyardBackWall = BABYLON.MeshBuilder.CreateBox("courtyardBackWall", {width: courtyardWidth + wallThickness, height: wallHeight, depth: wallThickness}, scene);
        courtyardBackWall.position.set(0, wallHeight / 2, courtyardBackZ);
        courtyardBackWall.checkCollisions = true;
        courtyardBackWall.parent = courtyardGroup;

        const courtyardSideWallL = BABYLON.MeshBuilder.CreateBox("courtyardSideWallL", {width: wallThickness, height: wallHeight, depth: courtyardDepth}, scene);
        courtyardSideWallL.position.set(-courtyardWidth / 2, wallHeight / 2, courtyardCenterZ);
        courtyardSideWallL.checkCollisions = true;
        courtyardSideWallL.parent = courtyardGroup;

        const courtyardSideWallR = BABYLON.MeshBuilder.CreateBox("courtyardSideWallR", {width: wallThickness, height: wallHeight, depth: courtyardDepth}, scene);
        courtyardSideWallR.position.set(courtyardWidth / 2, wallHeight / 2, courtyardCenterZ);
        courtyardSideWallR.checkCollisions = true;
        courtyardSideWallR.parent = courtyardGroup;

        const gapWidth = (courtyardWidth - roomConfig.width) / 2;
        const gapWallZ = -roomConfig.depth / 2;

        const courtyardConnectL = BABYLON.MeshBuilder.CreateBox("courtyardConnectL", {width: gapWidth, height: wallHeight, depth: wallThickness}, scene);
        courtyardConnectL.position.set(-roomConfig.width / 2 - gapWidth / 2, wallHeight / 2, gapWallZ);
        courtyardConnectL.checkCollisions = true;
        courtyardConnectL.parent = courtyardGroup;

        const courtyardConnectR = BABYLON.MeshBuilder.CreateBox("courtyardConnectR", {width: gapWidth, height: wallHeight, depth: wallThickness}, scene);
        courtyardConnectR.position.set(roomConfig.width / 2 + gapWidth / 2, wallHeight / 2, gapWallZ);
        courtyardConnectR.checkCollisions = true;
        courtyardConnectR.parent = courtyardGroup;

        const concreteWallMat = new BABYLON.StandardMaterial("concreteWallMat", scene);
        concreteWallMat.diffuseColor = new BABYLON.Color3(0.65, 0.67, 0.7);
        courtyardBackWall.material = concreteWallMat;
        courtyardSideWallL.material = concreteWallMat;
        courtyardSideWallR.material = concreteWallMat;
        courtyardConnectL.material = concreteWallMat;
        courtyardConnectR.material = concreteWallMat;
    };

    createCourtyard();

    // Load artworks from database once at startup
    loadArtworksFromDatabase(scene);
    
    // ROOM LAYOUT RECALCULATION
    updateLayout = () => {
        const w = roomConfig.width;
        const d = roomConfig.depth;
        const h = roomConfig.wallHeight;
        const halfW = w / 2;
        const halfD = d / 2;
        const wallOffset = roomConfig.wallThickness / 2;
        const wallCenterY = h / 2;

        if (ceilingMesh) {
            ceilingMesh.position.y = h;
        }

        if (roofMesh) {
            roofMesh.position.y = h; 
        }

        ["north", "east", "west"].forEach(wallId => {
            if (wallMeshes[wallId] && wallMeshes[wallId].scaling) {
                wallMeshes[wallId].scaling.y = h / 9.0;
            }
        });

        wallMeshes.north.position.set(0, wallCenterY, halfD);
        wallMeshes.south.position.set(0, wallCenterY, -halfD);
        wallMeshes.east.position.set(halfW, wallCenterY, 0);
        wallMeshes.west.position.set(-halfW, wallCenterY, 0);

        interactiveArtworks.forEach((art) => {
            if (!art.metadata || !art.metadata.wallId) return;

            const wallId = art.metadata.wallId;
            const relOffset = art.metadata.relativeOffset;
            const surfaceGap = 0.01;

            art.position.y = art.metadata.heightY;

            if (wallId === "north") {
                art.position.x = w * relOffset;
                art.position.z = halfD - wallOffset - surfaceGap;
                art.rotation.y = 0;
            } else if (wallId === "south") {
                art.position.x = w * relOffset;
                art.position.z = -halfD + wallOffset + surfaceGap;
                art.rotation.y = Math.PI;
            } else if (wallId === "east") {
                art.position.x = halfW - wallOffset - surfaceGap;
                art.position.z = d * relOffset;
                art.rotation.y = Math.PI / 2;
            } else if (wallId === "west") {
                art.position.x = -halfW + wallOffset + surfaceGap;
                art.position.z = d * relOffset;
                art.rotation.y = -Math.PI / 2;
            }
        });
    };

    camera.setTarget(new BABYLON.Vector3(camera.position.x, camera.position.y, camera.position.z + 10));

    const isMeshInView = (mesh) => {
        const frustumPlanes = BABYLON.Frustum.GetPlanes(camera.getTransformationMatrix());
        return mesh.isInFrustum(frustumPlanes);
    };

    scene.onBeforeRenderObservable.add(() => {
        camera.fov += (targetFov - camera.fov) * 0.15;

        if (activeArtwork) {
            const currentDist = BABYLON.Vector3.Distance(camera.position, activeArtwork.getAbsolutePosition());
            const exitThreshold = activeArtwork.metadata.triggerDistance + 1.2;
            const inView = isMeshInView(activeArtwork);
            
            if (currentDist > exitThreshold || !inView) {
                hideArtworkInfo();
            }
        }

        for (const art of interactiveArtworks) {
            const dist = BABYLON.Vector3.Distance(camera.position, art.getAbsolutePosition());

            if (!activeArtwork) {
                const inView = isMeshInView(art);
                if (dist < art.metadata.triggerDistance && inView) {
                    showArtworkInfo(art);
                }
            }
        }
    });

    return scene;
};

const scene = createScene();

engine.runRenderLoop(function () {
    scene.render();
});

window.addEventListener("resize", function () {
    engine.resize();
});
