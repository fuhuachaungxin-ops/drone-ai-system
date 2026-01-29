// 全局变量
let scene, camera, renderer, drone, airportsGroup, flightPathGroup;
let socket;
let isConnected = false;

// 地图相关
let currentMapCenter = { lat: 23.0, lng: 113.8 }; // 广州地区
let mapScale = 0.01; // 经纬度到3D坐标的缩放比例
let mapGroup, terrain, mapMaterial; // 地图相关对象

// 机场和飞行数据
let airports = {};
let airportMeshes = {};
let currentFlightPlan = null;
let isFlying = false;
let flightPhase = 'standby'; // standby, takeoff, climb, cruise, landing, arrived

// 无人机状态
let droneState = {
    currentAirport: null,
    destination: null,
    phase: 'standby',
    altitude: 20
};

// 初始化无人机数据
let droneData = {
    location: '系统待命',
    lat: 23.0,
    lng: 113.8,
    altitude: 20
};

// 初始化 3D 场景
function initScene() {
    // 创建场景
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0a0a);
    scene.fog = new THREE.Fog(0x0a0a0a, 50, 200);

    // 创建相机
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(30, 25, 30);
    camera.lookAt(0, 0, 0);

    // 创建渲染器
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.getElementById('container').appendChild(renderer.domElement);

    // 创建地面和环境
    createEnvironment();
    
    // 创建机场（将在 WebSocket 连接后更新）
    createAirports();
    
    // 创建无人机
    createDrone();
    
    // 创建飞行路径组
    flightPathGroup = new THREE.Group();
    scene.add(flightPathGroup);
    
    // 添加光源
    addLights();
    
    // 添加控制器
    addControls();
    
    // 隐藏加载提示
    document.getElementById('loading').style.display = 'none';
}

// 创建环境
function createEnvironment() {
    // 创建地面
    const groundGeometry = new THREE.PlaneGeometry(500, 500);
    const groundMaterial = new THREE.MeshLambertMaterial({ 
        color: 0x2d4a2b,
        transparent: true,
        opacity: 0.8
    });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    
    // 创建网格
    const gridHelper = new THREE.GridHelper(500, 50, 0x00ff88, 0x004422);
    gridHelper.material.transparent = true;
    gridHelper.material.opacity = 0.3;
    scene.add(gridHelper);
    
    // 添加一些城市建筑
    createCityBuildings();
}

// 创建城市建筑
function createCityBuildings() {
    const buildingGroup = new THREE.Group();
    
    // 创建随机建筑
    for (let i = 0; i < 30; i++) {
        const width = 5 + Math.random() * 10;
        const height = 10 + Math.random() * 40;
        const depth = 5 + Math.random() * 10;
        
        const geometry = new THREE.BoxGeometry(width, height, depth);
        const material = new THREE.MeshLambertMaterial({ 
            color: new THREE.Color().setHSL(0, 0, 0.3 + Math.random() * 0.3)
        });
        const building = new THREE.Mesh(geometry, material);
        
        building.position.x = (Math.random() - 0.5) * 400;
        building.position.z = (Math.random() - 0.5) * 400;
        building.position.y = height / 2;
        
        building.castShadow = true;
        building.receiveShadow = true;
        
        buildingGroup.add(building);
    }
    
    scene.add(buildingGroup);
}

// 创建地形
function createTerrain() {
    const terrainSize = 200;
    const terrainSegments = 64;
    
    // 创建地形几何体
    const terrainGeometry = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegments, terrainSegments);
    
    // 添加高度变化（模拟地形起伏）
    const vertices = terrainGeometry.attributes.position.array;
    for (let i = 0; i < vertices.length; i += 3) {
        const x = vertices[i];
        const z = vertices[i + 2];
        // 使用噪声函数创建地形高度
        vertices[i + 1] = (Math.sin(x * 0.02) * Math.cos(z * 0.02) * 3) + 
                         (Math.sin(x * 0.05) * Math.cos(z * 0.05) * 1.5) +
                         (Math.random() - 0.5) * 0.5;
    }
    terrainGeometry.attributes.position.needsUpdate = true;
    terrainGeometry.computeVertexNormals();
    
    // 地形材质
    const terrainMaterial = new THREE.MeshLambertMaterial({
        color: 0x4a5d23,
        wireframe: false
    });
    
    terrain = new THREE.Mesh(terrainGeometry, terrainMaterial);
    terrain.rotation.x = -Math.PI / 2;
    terrain.receiveShadow = true;
    mapGroup.add(terrain);
}

// 加载地图纹理
function loadMapTexture() {
    // 使用 OpenStreetMap 瓦片服务
    const zoom = 12;
    const tileX = Math.floor((currentMapCenter.lng + 180) / 360 * Math.pow(2, zoom));
    const tileY = Math.floor((1 - Math.log(Math.tan(currentMapCenter.lat * Math.PI / 180) + 1 / Math.cos(currentMapCenter.lat * Math.PI / 180)) / Math.PI) / 2 * Math.pow(2, zoom));
    
    // 创建地图平面
    const mapGeometry = new THREE.PlaneGeometry(180, 180);
    
    // 使用卫星图像纹理
    const loader = new THREE.TextureLoader();
    
    // 创建一个带有城市纹理的材质
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    
    // 绘制城市风格的纹理
    drawCityTexture(ctx, canvas.width, canvas.height);
    
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 4);
    
    mapMaterial = new THREE.MeshLambertMaterial({
        map: texture,
        transparent: true,
        opacity: 0.8
    });
    
    const mapPlane = new THREE.Mesh(mapGeometry, mapMaterial);
    mapPlane.rotation.x = -Math.PI / 2;
    mapPlane.position.y = 0.1;
    mapGroup.add(mapPlane);
    
    // 添加城市建筑
    addCityBuildings();
}

// 绘制城市纹理
function drawCityTexture(ctx, width, height) {
    // 背景
    ctx.fillStyle = '#2d4a2b';
    ctx.fillRect(0, 0, width, height);
    
    // 绘制道路网格
    ctx.strokeStyle = '#555555';
    ctx.lineWidth = 2;
    
    const gridSize = 32;
    for (let x = 0; x < width; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
    }
    
    for (let y = 0; y < height; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }
    
    // 绘制建筑区块
    ctx.fillStyle = '#444444';
    for (let x = 4; x < width; x += gridSize) {
        for (let y = 4; y < height; y += gridSize) {
            if (Math.random() > 0.3) {
                const buildingWidth = gridSize - 8;
                const buildingHeight = gridSize - 8;
                ctx.fillRect(x, y, buildingWidth, buildingHeight);
            }
        }
    }
    
    // 添加一些绿地
    ctx.fillStyle = '#4a7c59';
    for (let i = 0; i < 20; i++) {
        const x = Math.random() * width;
        const y = Math.random() * height;
        const size = 10 + Math.random() * 20;
        ctx.fillRect(x, y, size, size);
    }
    
    // 添加水体
    ctx.fillStyle = '#2e5984';
    ctx.beginPath();
    ctx.arc(width * 0.7, height * 0.3, 30, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.beginPath();
    ctx.arc(width * 0.2, height * 0.8, 25, 0, Math.PI * 2);
    ctx.fill();
}

// 添加城市建筑
function addCityBuildings() {
    const buildingGroup = new THREE.Group();
    
    // 创建不同高度的建筑
    const buildingTypes = [
        { width: 8, depth: 8, height: 15, color: 0x666666 },
        { width: 12, depth: 6, height: 25, color: 0x555555 },
        { width: 6, depth: 10, height: 20, color: 0x777777 },
        { width: 15, depth: 15, height: 35, color: 0x444444 },
        { width: 4, depth: 4, height: 8, color: 0x888888 }
    ];
    
    // 在地图上随机放置建筑
    for (let i = 0; i < 50; i++) {
        const buildingType = buildingTypes[Math.floor(Math.random() * buildingTypes.length)];
        
        const geometry = new THREE.BoxGeometry(buildingType.width, buildingType.height, buildingType.depth);
        const material = new THREE.MeshLambertMaterial({ color: buildingType.color });
        const building = new THREE.Mesh(geometry, material);
        
        // 随机位置
        building.position.x = (Math.random() - 0.5) * 160;
        building.position.z = (Math.random() - 0.5) * 160;
        building.position.y = buildingType.height / 2;
        
        building.castShadow = true;
        building.receiveShadow = true;
        
        buildingGroup.add(building);
    }
    
    // 添加地标建筑
    addLandmarkBuildings(buildingGroup);
    
    mapGroup.add(buildingGroup);
}

// 添加地标建筑
function addLandmarkBuildings(group) {
    // 中央塔楼
    const towerGeometry = new THREE.CylinderGeometry(3, 5, 60, 8);
    const towerMaterial = new THREE.MeshLambertMaterial({ color: 0x00ff88 });
    const tower = new THREE.Mesh(towerGeometry, towerMaterial);
    tower.position.set(0, 30, 0);
    tower.castShadow = true;
    
    // 塔顶LED
    const ledGeometry = new THREE.SphereGeometry(1);
    const ledMaterial = new THREE.MeshBasicMaterial({ 
        color: 0x00ff88, 
        emissive: 0x00ff88,
        emissiveIntensity: 0.8
    });
    const led = new THREE.Mesh(ledGeometry, ledMaterial);
    led.position.set(0, 62, 0);
    
    group.add(tower);
    group.add(led);
    
    // 添加一些特色建筑
    const landmarks = [
        { x: -40, z: -30, width: 20, height: 45, depth: 15, color: 0x4a90e2 },
        { x: 50, z: 20, width: 15, height: 55, depth: 15, color: 0xe24a4a },
        { x: -20, z: 60, width: 25, height: 30, depth: 20, color: 0x7ed321 },
        { x: 30, z: -50, width: 18, height: 40, depth: 12, color: 0xf5a623 }
    ];
    
    landmarks.forEach(landmark => {
        const geometry = new THREE.BoxGeometry(landmark.width, landmark.height, landmark.depth);
        const material = new THREE.MeshLambertMaterial({ color: landmark.color });
        const building = new THREE.Mesh(geometry, material);
        
        building.position.set(landmark.x, landmark.height / 2, landmark.z);
        building.castShadow = true;
        building.receiveShadow = true;
        
        group.add(building);
    });
}

// 创建机场
function createAirports() {
    airportsGroup = new THREE.Group();
    scene.add(airportsGroup);
    
    // 默认机场位置（将被服务器数据覆盖）
    const defaultAirports = {
        airport1: { name: '顶好大厦机场', lat: 23.018, lng: 113.766, altitude: 20 },
        airport2: { name: '创投大厦机场', lat: 22.950, lng: 113.894, altitude: 25 },
        airport3: { name: '怡丰昌盛机场', lat: 23.010, lng: 113.757, altitude: 18 }
    };
    
    Object.keys(defaultAirports).forEach(key => {
        createAirportMesh(key, defaultAirports[key]);
    });
}

// 创建单个机场模型
function createAirportMesh(airportKey, airport) {
    const airportGroup = new THREE.Group();
    
    // 机场平台
    const platformGeometry = new THREE.CylinderGeometry(12, 12, 3, 16);
    const platformMaterial = new THREE.MeshLambertMaterial({ 
        color: 0x444444,
        transparent: true,
        opacity: 0.9
    });
    const platform = new THREE.Mesh(platformGeometry, platformMaterial);
    platform.position.y = 1.5;
    platform.castShadow = true;
    platform.receiveShadow = true;
    airportGroup.add(platform);
    
    // 停机坪标记
    const markGeometry = new THREE.CylinderGeometry(8, 8, 0.2, 16);
    const markMaterial = new THREE.MeshBasicMaterial({ 
        color: 0x00ff88,
        transparent: true,
        opacity: 0.8
    });
    const mark = new THREE.Mesh(markGeometry, markMaterial);
    mark.position.y = 3.1;
    airportGroup.add(mark);
    
    // 机场指示灯
    const lightGeometry = new THREE.SphereGeometry(1);
    const lightMaterial = new THREE.MeshBasicMaterial({ 
        color: 0xff4444,
        emissive: 0xff4444,
        emissiveIntensity: 1.0
    });
    const light = new THREE.Mesh(lightGeometry, lightMaterial);
    light.position.y = 6;
    airportGroup.add(light);
    
    // 转换坐标
    const x = (airport.lng - currentMapCenter.lng) / mapScale;
    const z = -(airport.lat - currentMapCenter.lat) / mapScale;
    airportGroup.position.set(x, airport.altitude, z);
    
    // 存储引用
    airportMeshes[airportKey] = airportGroup;
    airportsGroup.add(airportGroup);
    
    console.log(`✈️ 创建机场: ${airport.name} at (${x.toFixed(1)}, ${airport.altitude}, ${z.toFixed(1)})`);
}

// 创建无人机模型
function createDrone() {
    const droneGroup = new THREE.Group();
    
    // 主体（立方体）
    const bodyGeometry = new THREE.BoxGeometry(2, 0.5, 2);
    const bodyMaterial = new THREE.MeshPhongMaterial({ 
        color: 0x333333,
        shininess: 100
    });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.castShadow = true;
    droneGroup.add(body);
    
    // 四个螺旋桨臂
    const armGeometry = new THREE.CylinderGeometry(0.1, 0.1, 3);
    const armMaterial = new THREE.MeshPhongMaterial({ color: 0x666666 });
    
    const positions = [
        { x: 1.5, z: 1.5, rotation: Math.PI / 4 },
        { x: -1.5, z: 1.5, rotation: -Math.PI / 4 },
        { x: 1.5, z: -1.5, rotation: -Math.PI / 4 },
        { x: -1.5, z: -1.5, rotation: Math.PI / 4 }
    ];
    
    positions.forEach(pos => {
        const arm = new THREE.Mesh(armGeometry, armMaterial);
        arm.position.set(pos.x, 0, pos.z);
        arm.rotation.z = pos.rotation;
        arm.castShadow = true;
        droneGroup.add(arm);
        
        // 螺旋桨
        const propGeometry = new THREE.CylinderGeometry(0.8, 0.8, 0.05);
        const propMaterial = new THREE.MeshPhongMaterial({ 
            color: 0x00ff88,
            transparent: true,
            opacity: 0.7
        });
        const prop = new THREE.Mesh(propGeometry, propMaterial);
        prop.position.set(pos.x * 1.3, 0.3, pos.z * 1.3);
        droneGroup.add(prop);
    });
    
    // LED 指示灯
    const ledGeometry = new THREE.SphereGeometry(0.1);
    const ledMaterial = new THREE.MeshBasicMaterial({ 
        color: 0x00ff88,
        emissive: 0x00ff88,
        emissiveIntensity: 0.5
    });
    const led = new THREE.Mesh(ledGeometry, ledMaterial);
    led.position.set(0, 0.5, 0);
    droneGroup.add(led);
    
    // 设置初始位置
    droneGroup.position.set(0, droneData.altitude, 0);
    
    drone = droneGroup;
    scene.add(drone);
}

// 添加光源
function addLights() {
    // 环境光
    const ambientLight = new THREE.AmbientLight(0x404040, 0.3);
    scene.add(ambientLight);
    
    // 主光源
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(50, 50, 50);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 500;
    directionalLight.shadow.camera.left = -50;
    directionalLight.shadow.camera.right = 50;
    directionalLight.shadow.camera.top = 50;
    directionalLight.shadow.camera.bottom = -50;
    scene.add(directionalLight);
    
    // 点光源（跟随无人机）
    const pointLight = new THREE.PointLight(0x00ff88, 0.5, 20);
    pointLight.position.set(0, 0, 0);
    drone.add(pointLight);
}

// 添加简单的相机控制
function addControls() {
    let mouseDown = false;
    let mouseX = 0;
    let mouseY = 0;
    let cameraDistance = 80;
    let cameraAngleX = 0;
    let cameraAngleY = Math.PI / 6; // 初始俯视角度
    
    document.addEventListener('mousedown', (event) => {
        mouseDown = true;
        mouseX = event.clientX;
        mouseY = event.clientY;
    });
    
    document.addEventListener('mouseup', () => {
        mouseDown = false;
    });
    
    document.addEventListener('mousemove', (event) => {
        if (!mouseDown) return;
        
        const deltaX = event.clientX - mouseX;
        const deltaY = event.clientY - mouseY;
        
        // 更新相机角度
        cameraAngleX -= deltaX * 0.01;
        cameraAngleY += deltaY * 0.01;
        cameraAngleY = Math.max(0.1, Math.min(Math.PI / 2, cameraAngleY));
        
        updateCameraPosition();
        
        mouseX = event.clientX;
        mouseY = event.clientY;
    });
    
    // 滚轮缩放
    document.addEventListener('wheel', (event) => {
        cameraDistance += event.deltaY * 0.1;
        cameraDistance = Math.max(20, Math.min(200, cameraDistance));
        updateCameraPosition();
    });
    
    // 键盘控制
    document.addEventListener('keydown', (event) => {
        switch(event.key) {
            case 'w':
            case 'W':
                cameraAngleY = Math.max(0.1, cameraAngleY - 0.1);
                updateCameraPosition();
                break;
            case 's':
            case 'S':
                cameraAngleY = Math.min(Math.PI / 2, cameraAngleY + 0.1);
                updateCameraPosition();
                break;
            case 'a':
            case 'A':
                cameraAngleX -= 0.1;
                updateCameraPosition();
                break;
            case 'd':
            case 'D':
                cameraAngleX += 0.1;
                updateCameraPosition();
                break;
            case 'q':
            case 'Q':
                cameraDistance = Math.max(20, cameraDistance - 5);
                updateCameraPosition();
                break;
            case 'e':
            case 'E':
                cameraDistance = Math.min(200, cameraDistance + 5);
                updateCameraPosition();
                break;
        }
    });
    
    function updateCameraPosition() {
        if (!drone) return;
        
        const targetPos = drone.position;
        
        // 计算相机位置
        const x = targetPos.x + Math.sin(cameraAngleX) * Math.cos(cameraAngleY) * cameraDistance;
        const y = targetPos.y + Math.sin(cameraAngleY) * cameraDistance;
        const z = targetPos.z + Math.cos(cameraAngleX) * Math.cos(cameraAngleY) * cameraDistance;
        
        camera.position.set(x, y, z);
        camera.lookAt(targetPos);
    }
    
    // 初始化相机位置
    setTimeout(updateCameraPosition, 100);
}

// 初始化 WebSocket 连接
function initSocket() {
    // 检查 Socket.IO 是否可用
    if (typeof io === 'undefined') {
        console.log('⚠️ Socket.IO 不可用，使用 HTTP 模式');
        isConnected = false;
        updateConnectionStatus();
        return;
    }
    
    try {
        socket = io();
        
        socket.on('connect', () => {
            console.log('WebSocket 连接成功');
            isConnected = true;
            updateConnectionStatus();
        });
        
        socket.on('disconnect', () => {
            console.log('WebSocket 连接断开');
            isConnected = false;
            updateConnectionStatus();
        });
        
        socket.on('systemInit', (data) => {
            console.log('🔌 系统初始化:', data);
            airports = data.airports;
            updateAirportsDisplay();
            updateSystemStatus(data.systemState);
        });
        
        socket.on('flightDispatch', (data) => {
            console.log('🚁 收到飞行调度:', data);
            executeFlightPlan(data.flightPlan);
            updateFlightInfo(data);
        });
        
        socket.on('flightCompleted', (data) => {
            console.log('✅ 飞行完成:', data);
            onFlightCompleted(data);
        });
        
        // 连接超时处理
        setTimeout(() => {
            if (!isConnected) {
                console.log('⚠️ WebSocket 连接超时，切换到 HTTP 模式');
                updateConnectionStatus();
            }
        }, 5000);
        
    } catch (error) {
        console.log('❌ WebSocket 初始化失败:', error);
        isConnected = false;
        updateConnectionStatus();
    }
}

// 更新连接状态显示
function updateConnectionStatus() {
    const statusDot = document.getElementById('status-dot');
    const statusText = document.getElementById('status-text');
    
    if (isConnected) {
        statusDot.className = 'status-dot connected';
        statusText.textContent = '已连接 (WebSocket)';
    } else {
        statusDot.className = 'status-dot disconnected';
        statusText.textContent = 'HTTP 模式';
        
        // 在 HTTP 模式下，尝试测试服务器连接
        testServerConnection();
    }
}

// 测试服务器连接
async function testServerConnection() {
    try {
        const response = await fetch('/airports');
        if (response.ok) {
            const data = await response.json();
            if (data.airports) {
                airports = data.airports;
                updateAirportsDisplay();
                document.getElementById('status-text').textContent = 'HTTP 模式 (已连接)';
            }
        }
    } catch (error) {
        console.log('服务器连接测试失败:', error);
        document.getElementById('status-text').textContent = 'HTTP 模式 (离线)';
    }
}

// 执行飞行计划 - 完整的升空->巡航->降落动画
function executeFlightPlan(flightPlan) {
    if (isFlying) {
        console.log('⚠️ 无人机正在飞行中，忽略新任务');
        return;
    }
    
    isFlying = true;
    currentFlightPlan = flightPlan;
    flightPhase = 'takeoff';
    
    console.log(`🚁 开始执行飞行计划: ${flightPlan.flightId}`);
    console.log(`📍 ${flightPlan.departure.airport} → ${flightPlan.destination.name}`);
    
    // 清除之前的飞行路径
    clearFlightPath();
    
    // 绘制飞行路径
    drawFlightPath(flightPlan.flightPath);
    
    // 将无人机移动到起飞机场
    const startCoords = flightPlan.departure.coordinates;
    const startX = (startCoords[0] - currentMapCenter.lng) / mapScale;
    const startZ = -(startCoords[1] - currentMapCenter.lat) / mapScale;
    const startY = startCoords[2];
    
    drone.position.set(startX, startY, startZ);
    
    // 开始飞行动画序列
    executeFlightSequence(flightPlan.flightPath, 0);
}

// 执行飞行序列
function executeFlightSequence(flightPath, currentIndex) {
    if (currentIndex >= flightPath.length) {
        // 飞行完成
        isFlying = false;
        flightPhase = 'arrived';
        updateFlightStatus('已到达目的地');
        return;
    }
    
    const waypoint = flightPath[currentIndex];
    const coords = waypoint.coordinates;
    
    // 转换坐标
    const targetX = (coords[0] - currentMapCenter.lng) / mapScale;
    const targetZ = -(coords[1] - currentMapCenter.lat) / mapScale;
    const targetY = coords[2];
    
    // 更新飞行阶段
    flightPhase = waypoint.phase;
    updateFlightStatus(waypoint.description);
    
    console.log(`✈️ 飞行阶段: ${waypoint.phase} - ${waypoint.description}`);
    
    // 计算飞行时间（基于距离和阶段）
    const distance = drone.position.distanceTo(new THREE.Vector3(targetX, targetY, targetZ));
    let duration = 2000; // 默认2秒
    
    switch (waypoint.phase) {
        case 'takeoff':
            duration = 3000; // 起飞较慢
            break;
        case 'climb':
            duration = 4000; // 爬升需要时间
            break;
        case 'cruise':
            duration = Math.max(3000, distance * 100); // 巡航根据距离
            break;
        case 'landing':
            duration = 3000; // 降落较慢
            break;
    }
    
    // 执行飞行动画
    animateDroneTo(targetX, targetY, targetZ, duration, () => {
        // 继续下一个航点
        setTimeout(() => {
            executeFlightSequence(flightPath, currentIndex + 1);
        }, 500); // 每个航点间停留0.5秒
    });
}

// 绘制飞行路径
function drawFlightPath(flightPath) {
    const points = [];
    
    flightPath.forEach(waypoint => {
        const coords = waypoint.coordinates;
        const x = (coords[0] - currentMapCenter.lng) / mapScale;
        const z = -(coords[1] - currentMapCenter.lat) / mapScale;
        const y = coords[2];
        points.push(new THREE.Vector3(x, y, z));
    });
    
    // 创建路径线
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({ 
        color: 0x00ff88,
        transparent: true,
        opacity: 0.8,
        linewidth: 3
    });
    const line = new THREE.Line(geometry, material);
    flightPathGroup.add(line);
    
    // 添加航点标记
    points.forEach((point, index) => {
        const markerGeometry = new THREE.SphereGeometry(1);
        const markerMaterial = new THREE.MeshBasicMaterial({ 
            color: 0xffff00,
            emissive: 0xffff00,
            emissiveIntensity: 0.5
        });
        const marker = new THREE.Mesh(markerGeometry, markerMaterial);
        marker.position.copy(point);
        flightPathGroup.add(marker);
    });
}

// 清除飞行路径
function clearFlightPath() {
    while (flightPathGroup.children.length > 0) {
        flightPathGroup.remove(flightPathGroup.children[0]);
    }
}

// 更新飞行信息显示
function updateFlightInfo(data) {
    const flightPlan = data.flightPlan;
    
    document.getElementById('location').textContent = 
        `${flightPlan.departure.airport} → ${flightPlan.destination.name}`;
    document.getElementById('latitude').textContent = 
        flightPlan.destination.coordinates[1].toFixed(6);
    document.getElementById('longitude').textContent = 
        flightPlan.destination.coordinates[0].toFixed(6);
    document.getElementById('altitude').textContent = 
        flightPlan.destination.coordinates[2] + ' m';
    
    updateFlightStatus(`准备从${flightPlan.departure.airport}起飞`);
}

// 更新飞行状态
function updateFlightStatus(status) {
    const statusElement = document.getElementById('flight-status');
    if (statusElement) {
        statusElement.textContent = status;
    }
}

// 更新系统状态
function updateSystemStatus(systemState) {
    // 可以在这里更新系统状态显示
    console.log('📊 系统状态更新:', systemState);
}

// 飞行完成处理
function onFlightCompleted(data) {
    isFlying = false;
    flightPhase = 'standby';
    updateFlightStatus('待命中');
    
    // 清除飞行路径
    setTimeout(() => {
        clearFlightPath();
    }, 5000); // 5秒后清除路径
}

// 更新机场显示
function updateAirportsDisplay() {
    if (!airports) return;
    
    // 清除现有机场
    while (airportsGroup.children.length > 0) {
        airportsGroup.remove(airportsGroup.children[0]);
    }
    airportMeshes = {};
    
    // 重新创建机场
    Object.keys(airports).forEach(key => {
        const airport = airports[key];
        createAirportMesh(key, airport);
    });
}
    if (isFlying) return;
    
    isFlying = true;
    flightPath = pathData;
    
    console.log(`🚁 开始飞行: ${pathData.start_node} → ${pathData.target_node}`);
    console.log(`📏 距离: ${pathData.distance.toFixed(2)}km, 预计时间: ${pathData.estimated_time}分钟`);
    
    // 更新UI显示
    updateFlightInfo(pathData);
    
    // 执行飞行动画
    animateFlightPath(pathData.path_coordinates);
}

// 更新飞行信息显示
function updateFlightInfo(pathData) {
    document.getElementById('location').textContent = `${pathData.start_node} → ${pathData.target_node}`;
    document.getElementById('latitude').textContent = pathData.end_point.lat.toFixed(6);
    document.getElementById('longitude').textContent = pathData.end_point.lng.toFixed(6);
    document.getElementById('altitude').textContent = pathData.end_point.altitude + ' m';
    
    // 添加飞行状态信息
    const statusElement = document.getElementById('flight-status');
    if (statusElement) {
        statusElement.textContent = `飞行中 (${pathData.distance.toFixed(2)}km, ${pathData.estimated_time}min)`;
    }
}

// 动画飞行路径
function animateFlightPath(coordinates) {
    if (!drone || coordinates.length < 2) return;
    
    let currentIndex = 0;
    
    function flyToNextPoint() {
        if (currentIndex >= coordinates.length) {
            isFlying = false;
            return;
        }
        
        const targetCoord = coordinates[currentIndex];
        const x = (targetCoord.lng - currentMapCenter.lng) / mapScale;
        const z = -(targetCoord.lat - currentMapCenter.lat) / mapScale;
        const y = targetCoord.altitude;
        
        console.log(`飞向点 ${currentIndex + 1}/${coordinates.length}: (${x}, ${y}, ${z})`);
        
        // 计算飞行时间（基于距离）
        const currentPos = drone.position;
        const distance = Math.sqrt(
            Math.pow(x - currentPos.x, 2) + 
            Math.pow(y - currentPos.y, 2) + 
            Math.pow(z - currentPos.z, 2)
        );
        const duration = Math.max(2000, distance * 50); // 最少2秒
        
        animateDroneTo(x, y, z, duration, () => {
            currentIndex++;
            setTimeout(flyToNextPoint, 500); // 每个点之间停留0.5秒
        });
    }
    
    flyToNextPoint();
}

// 更新无人机状态
function updateDroneStatus(status, location) {
    const statusElement = document.getElementById('flight-status');
    if (statusElement) {
        switch(status) {
            case 'standby':
                statusElement.textContent = '待命中';
                break;
            case 'flying':
                statusElement.textContent = '飞行中';
                break;
            case 'arrived':
                statusElement.textContent = `已到达 ${location}`;
                break;
        }
    }
}

// 更新机场显示
function updateAirportsDisplay() {
    if (!airports || !airportsGroup) return;
    
    Object.keys(airports).forEach(airportKey => {
        const airport = airports[airportKey];
        if (!airportMeshes[airportKey]) {
            createAirportMesh(airportKey, airport);
        }
    });
}
    droneData = { ...droneData, ...data };
    
    // 更新 UI 显示
    document.getElementById('location').textContent = droneData.location;
    document.getElementById('latitude').textContent = droneData.lat.toFixed(6);
    document.getElementById('longitude').textContent = droneData.lng.toFixed(6);
    document.getElementById('altitude').textContent = droneData.altitude + ' m';
    
    // 如果位置变化较大，更新地图中心
    const latDiff = Math.abs(droneData.lat - currentMapCenter.lat);
    const lngDiff = Math.abs(droneData.lng - currentMapCenter.lng);
    
    if (latDiff > 0.1 || lngDiff > 0.1) {
        updateMapCenter(droneData.lat, droneData.lng);
    }
    
    // 平滑移动无人机到新位置
    if (drone) {
        // 将经纬度转换为 3D 坐标
        const x = (droneData.lng - currentMapCenter.lng) / mapScale;
        const z = -(droneData.lat - currentMapCenter.lat) / mapScale; // 注意 Z 轴方向
        const y = droneData.altitude;
        
        // 使用动画移动无人机
        animateDroneTo(x, y, z);
        
        // 更新相机跟随
        updateCameraFollow();
    }
}

// 更新地图中心
function updateMapCenter(lat, lng) {
    currentMapCenter = { lat, lng };
    console.log(`地图中心更新到: ${lat}, ${lng}`);
    
    // 这里可以重新加载地图纹理以显示新区域
    // 为了性能考虑，暂时只更新坐标系
}

// 更新相机跟随
function updateCameraFollow() {
    if (!drone) return;
    
    // 计算相机应该看向的位置（无人机位置）
    const targetPosition = drone.position.clone();
    
    // 平滑移动相机视角中心
    camera.lookAt(targetPosition);
}

// 动画移动无人机（增强版）
function animateDroneTo(targetX, targetY, targetZ, duration = 2000, callback = null) {
    if (!drone) return;eturn;
    
    const startPos = drone.position.clone();
    const targetPos = new THREE.Vector3(targetX, targetY, targetZ);
    const startTime = Date.now();
    
    function animate() {
        const elapsed = Date.now() - startTime;
        const progress = Math.min(elapsed / duration, 1);
        
        // 使用缓动函数
        const easeProgress = 1 - Math.pow(1 - progress, 3);
        
        drone.position.lerpVectors(startPos, targetPos, easeProgress);
        
        // 更新相机跟随
        updateCameraFollow();
        
        if (progress < 1) {
            requestAnimationFrame(animate);
        } else if (callback) {
            callback();
        }
    }
    
    animate();
}

// 渲染循环
function animate() {
    requestAnimationFrame(animate);
    
    // 旋转螺旋桨
    if (drone) {
        drone.children.forEach((child, index) => {
            if (index >= 5 && index <= 8) { // 螺旋桨
                child.rotation.y += 0.5;
            }
        });
    }
    
    renderer.render(scene, camera);
}

// 窗口大小调整
function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

// 初始化应用
function init() {
    // 检查 Three.js 是否加载成功
    if (typeof THREE === 'undefined') {
        console.error('❌ Three.js 加载失败');
        document.getElementById('loading').textContent = '3D 库加载失败，请检查网络连接';
        document.getElementById('loading').style.color = '#ff4444';
        return;
    }
    
    console.log('✅ Three.js 加载成功');
    
    try {
        initScene();
        console.log('✅ 3D 场景初始化完成');
        
        initSocket();
        console.log('✅ 网络连接初始化完成');
        
        animate();
        console.log('✅ 渲染循环启动');
        
        window.addEventListener('resize', onWindowResize);
        console.log('✅ 应用初始化完成');
        
    } catch (error) {
        console.error('❌ 应用初始化失败:', error);
        document.getElementById('loading').textContent = '应用初始化失败: ' + error.message;
        document.getElementById('loading').style.color = '#ff4444';
    }
}

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', () => {
    console.log('📱 页面加载完成，开始初始化...');
    
    // 延迟初始化，确保所有资源加载完成
    setTimeout(() => {
        init();
    }, 500);
});